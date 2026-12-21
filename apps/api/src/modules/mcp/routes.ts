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
import { Router, type NextFunction, type Request, type Response } from "express";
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
import type { McpAgents } from "./agents.js";
import { appMcpAgents } from "./agents-ai.js";

// ─── token management (browser session) ─────────────────────────────

export const mcpTokensRouter: Router = Router();
mcpTokensRouter.get("/", requireAuth(), listTokensHandler);
mcpTokensRouter.post(
  "/",
  requireAuth(),
  buildLimiter({ windowMs: 60 * 60 * 1000, max: 20, label: "token creation" }),
  createTokenHandler,
);
mcpTokensRouter.delete("/:id", requireAuth(), revokeTokenHandler);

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
}

/** The POST handler, with its IO injected so tests can drive it over real HTTP. */
export function buildMcpHandler(deps: McpHandlerDeps) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const clientName = clientNameOf(req.body);
      const principal = await deps.resolvePrincipal(req.headers["authorization"], clientName);
      if (!principal) {
        res.setHeader("WWW-Authenticate", 'Bearer realm="eSpace Hubs MCP"');
        jsonRpcError(
          res,
          401,
          -32001,
          "Missing or invalid token. Create one in eSpace Hubs under Settings, AI assistants.",
        );
        return;
      }

      const server = createMcpServer(
        principal,
        deps.data,
        { clientName, ip: req.ip ?? null, ua: req.get("user-agent") ?? null },
        { audit: deps.audit, writes: deps.writes, agents: deps.agents },
      );
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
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
});
mcpRouter.post("/", mcpIpCeiling, mcpCredentialLimiter, (req, res, next) => {
  void mcpHandler(req, res, next);
});
mcpRouter.get("/", methodNotAllowed);
mcpRouter.delete("/", methodNotAllowed);
