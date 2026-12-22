/**
 * /api/v1/mcp — the MCP endpoint (Streamable HTTP, stateless), and
 * /api/v1/mcp-tokens — the signed-in user's token management.
 *
 * The MCP endpoint takes no cookie: it authenticates with
 * `Authorization: Bearer esh_mcp_…` only. Stateless means one server +
 * transport per POST and no session id, so it runs the same on the
 * long-lived server and on Vercel. GET (server-sent stream) and DELETE
 * (session teardown) answer 405, as the spec allows for stateless servers.
 */

import { createHash } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import express, { Router, type NextFunction, type Request, type RequestHandler, type Response } from "express";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { writeAudit } from "../../lib/audit.js";
import { logger } from "../../lib/logger.js";
import { requireAuth } from "../../middleware/require-auth.js";
import { buildLimiter, ipKey } from "../../middleware/rate-limit.js";
import { mongoMcpData, type McpData } from "./data.js";
import { createMcpServer, type McpServerOptions } from "./server.js";
import {
  createTokenHandler,
  listTokensHandler,
  revokeTokenHandler,
} from "./token-controller.js";
import { resolveMcpPrincipal } from "./principal.js";
import type { McpPrincipal } from "./tokens.js";
import { mongoMcpWrites, type McpWrites } from "./writes.js";
import { mongoMcpManagerActions, type McpManagerActions } from "./manager-actions.js";
import type { McpAgents } from "./agents.js";
import { appMcpAgents } from "./agents-ai.js";
import { ObjectId } from "mongodb";
import { getUsersCollection } from "../../db/collections.js";
import { appOrigin } from "../../lib/app-url.js";
import { networkMeta } from "../../lib/audit.js";
import { HttpError } from "../../middleware/error-handler.js";
import { bearerChallenge, oauthUrls, type OAuthUrls } from "./oauth-core.js";
import { McpOAuthProvider } from "./oauth-provider.js";
import { buildOAuthConsentRouter, buildOAuthPublicRouter } from "./oauth-routes.js";
import {
  listConnections,
  mongoGrantStore,
  revokeConnection,
  toPublicConnection,
} from "./oauth-store.js";

// ─── token management (browser session) ─────────────────────────────

export const mcpTokensRouter: Router = Router();
mcpTokensRouter.get("/", requireAuth(), listTokensHandler);
mcpTokensRouter.post(
  "/",
  requireAuth(),
  buildLimiter({ windowMs: 60 * 60 * 1000, max: 20, label: "token creation" }),
  createTokenHandler,
);
// Apps connected through MCP sign-in (OAuth) — listed and revoked here too.
mcpTokensRouter.get("/connections", requireAuth(), (req, res, next) => {
  void (async () => {
    try {
      const s = req.session!;
      const rows = await listConnections(s.orgId, s.userId, new Date());
      res.json({ connections: rows.map(toPublicConnection) });
    } catch (err) {
      next(err);
    }
  })();
});
mcpTokensRouter.delete("/connections/:id", requireAuth(), (req, res, next) => {
  void (async () => {
    try {
      const s = req.session!;
      const id = String(req.params.id ?? "");
      if (!ObjectId.isValid(id)) throw new HttpError(404, "not_found", "No such connection.");
      const row = await revokeConnection(s.orgId, s.userId, new ObjectId(id), new Date());
      if (!row) throw new HttpError(404, "not_found", "No such connection.");
      await writeAudit({
        orgId: s.orgId,
        actorUserId: s.userId,
        actorRole: s.role,
        action: "mcp.oauth_revoke",
        targetType: "mcp_oauth_grant",
        targetId: id,
        before: { client: row.clientName, scopes: row.scopes },
        after: null,
        ...networkMeta(req),
      });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  })();
});
mcpTokensRouter.delete("/:id", requireAuth(), revokeTokenHandler);

// ─── MCP sign-in (OAuth) ────────────────────────────────────────────

/** Public URLs of the flow, from APP_URL (read per call so tests and env changes apply). */
export const mcpOAuthUrls = (): OAuthUrls => oauthUrls(appOrigin());
export const mcpOAuthProvider = new McpOAuthProvider(mongoGrantStore, mcpOAuthUrls);
/** Mounted at the app root, before the global CORS policy. */
export const mcpOAuthPublicRouter: Router = buildOAuthPublicRouter(mcpOAuthProvider, mcpOAuthUrls);
/** Mounted at /api/v1/oauth, after the session middleware. */
export const mcpOAuthConsentRouter: Router = buildOAuthConsentRouter({
  provider: mcpOAuthProvider,
  loadUser: async (req) => {
    const s = req.session;
    if (!s) return null;
    return getUsersCollection().then((c) => c.findOne({ _id: s.userId, orgId: s.orgId }));
  },
  audit: writeAudit,
});

// ─── the MCP endpoint (bearer token) ────────────────────────────────

/** Bucket per presented credential, so one busy assistant can't starve another. */
function credentialKey(req: Request): string {
  const auth = req.headers["authorization"];
  if (typeof auth !== "string" || !auth) return `mcp-ip:${ipKey(req)}`;
  return `mcp:${createHash("sha256").update(auth).digest("base64url").slice(0, 32)}`;
}

const mcpIpCeiling = buildLimiter({ windowMs: 60 * 1000, max: 300, label: "MCP" });
const mcpCredentialLimiter = buildLimiter({
  windowMs: 60 * 1000,
  max: 120,
  label: "MCP",
  keyGenerator: credentialKey,
});

function jsonRpcError(res: Response, status: number, code: number, message: string): void {
  res.status(status).json({ jsonrpc: "2.0", error: { code, message }, id: null });
}

/** `clientInfo.name` from an `initialize` request, when present. */
function clientNameOf(body: unknown): string | null {
  const first = Array.isArray(body) ? body[0] : body;
  const info = (first as { params?: { clientInfo?: { name?: unknown; version?: unknown } } })
    ?.params?.clientInfo;
  if (typeof info?.name !== "string") return null;
  return typeof info.version === "string" ? `${info.name} ${info.version}` : info.name;
}

export interface McpHandlerDeps {
  resolvePrincipal: (authorization: unknown, clientName: string | null) => Promise<McpPrincipal | null>;
  data: McpData;
  audit: McpServerOptions["audit"];
  writes?: McpWrites;
  agents?: McpAgents;
  manager?: McpManagerActions;
  /** Where the 401 challenge points clients to sign in (OAuth discovery). */
  oauthUrls?: () => OAuthUrls;
  /** Tests shorten this; production uses MCP_KEEP_ALIVE_MS. */
  keepAliveMs?: number;
}

/**
 * How often a call still running writes an SSE comment. In the split deploy
 * every request reaches this API through the web app's rewrite, and Next cuts
 * off an upstream that is silent for 30s: the caller gets a bare 500 while the
 * tool keeps running here. Must stay well under that.
 */
const MCP_KEEP_ALIVE_MS = 10_000;

/** The POST handler, with its IO injected so tests can drive it over real HTTP. */
export function buildMcpHandler(deps: McpHandlerDeps) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const clientName = clientNameOf(req.body);
      const principal = await deps.resolvePrincipal(req.headers["authorization"], clientName);
      if (!principal) {
        res.setHeader(
          "WWW-Authenticate",
          deps.oauthUrls
            ? bearerChallenge(deps.oauthUrls(), Boolean(req.headers["authorization"]))
            : 'Bearer realm="eSpace Hubs MCP"',
        );
        jsonRpcError(
          res,
          401,
          -32001,
          "Missing or invalid token. Sign in when your assistant asks, or create a token in eSpace Hubs under Settings, AI assistants.",
        );
        return;
      }

      const server = createMcpServer(
        principal,
        deps.data,
        { clientName, ip: req.ip ?? null, ua: req.get("user-agent") ?? null },
        { audit: deps.audit, writes: deps.writes, agents: deps.agents, manager: deps.manager },
      );
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        // Answer as an event stream, not one JSON body: a JSON answer sends
        // no byte until the tool is done, which a slow tool (the composer,
        // a large analyze_goals) doesn't survive. See MCP_KEEP_ALIVE_MS.
        enableJsonResponse: false,
        keepAliveMs: deps.keepAliveMs ?? MCP_KEEP_ALIVE_MS,
      });
      res.on("close", () => {
        void transport.close();
        void server.close();
      });
      await server.connect(transport);
      // pino-http widens req/res types; the transport only needs the Node objects.
      await transport.handleRequest(
        req as unknown as IncomingMessage,
        res as unknown as ServerResponse,
        req.body,
      );
    } catch (err) {
      logger.error(
        { err: err instanceof Error ? err.message : String(err) },
        "[mcp] request failed",
      );
      if (!res.headersSent) jsonRpcError(res, 500, -32603, "Internal error.");
      else next(err);
    }
  };
}

function methodNotAllowed(_req: Request, res: Response): void {
  res.setHeader("Allow", "POST");
  jsonRpcError(res, 405, -32000, "Method not allowed. This server is stateless: use POST.");
}

export const mcpRouter: Router = Router();
const mcpHandler = buildMcpHandler({
  resolvePrincipal: resolveMcpPrincipal,
  data: mongoMcpData,
  audit: writeAudit,
  writes: mongoMcpWrites,
  agents: appMcpAgents,
  manager: mongoMcpManagerActions,
  oauthUrls: mcpOAuthUrls,
});
/** A plan document of MAX_CARD_DOCUMENT_BYTES in base64, plus the rest of the call. */
export const mcpBody = express.json({ limit: "6mb" }) as unknown as RequestHandler;
mcpRouter.post("/", mcpIpCeiling, mcpCredentialLimiter, mcpBody, (req, res, next) => {
  void mcpHandler(req, res, next);
});
mcpRouter.get("/", methodNotAllowed);
mcpRouter.delete("/", methodNotAllowed);
