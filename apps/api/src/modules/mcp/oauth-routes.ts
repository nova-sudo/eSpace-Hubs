/**
 * MCP sign-in (OAuth) routes.
 *
 * Public, mounted at the app root BEFORE the global CORS policy (AI
 * platforms call these server to server, and browser-based MCP clients
 * from any origin may fetch discovery):
 *   GET  /.well-known/oauth-authorization-server         RFC 8414
 *   GET  /.well-known/oauth-protected-resource[/api/v1/mcp] RFC 9728
 *   GET  /api/v1/oauth/metadata/{authorization-server,protected-resource}
 *        (the same documents; next.config.mjs rewrites the web origin's
 *        /.well-known paths here)
 *   GET  /api/v1/oauth/authorize   → the website's consent page
 *   POST /api/v1/oauth/token       code / refresh grants (PKCE S256)
 *   POST /api/v1/oauth/register    dynamic client registration
 *   POST /api/v1/oauth/revoke      token revocation
 * The protocol handlers are the MCP SDK's; McpOAuthProvider decides.
 *
 * Session (the consent page, same origin, after the global middleware):
 *   POST /api/v1/oauth/requests/describe   what is asking, for which access
 *   POST /api/v1/oauth/requests/decide     approve or deny → redirect URL
 */

import cors from "cors";
import { Router, type NextFunction, type Request, type Response } from "express";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { authorizationHandler } from "@modelcontextprotocol/sdk/server/auth/handlers/authorize.js";
import { clientRegistrationHandler } from "@modelcontextprotocol/sdk/server/auth/handlers/register.js";
import { revocationHandler } from "@modelcontextprotocol/sdk/server/auth/handlers/revoke.js";
import { tokenHandler } from "@modelcontextprotocol/sdk/server/auth/handlers/token.js";
import type { AuditInput } from "../../lib/audit.js";
import { HttpError } from "../../middleware/error-handler.js";
import { requireAuth } from "../../middleware/require-auth.js";
import {
  MCP_PATH,
  OAUTH_PATH,
  authorizationServerMetadata,
  protectedResourceMetadata,
  type OAuthUrls,
} from "./oauth-core.js";
import type { ConsentUser, McpOAuthProvider } from "./oauth-provider.js";

type Handler = (req: Request, res: Response, next: NextFunction) => void;
const asHandler = (h: unknown): Handler => h as Handler;

export function buildOAuthPublicRouter(
  provider: McpOAuthProvider,
  urls: () => OAuthUrls,
  options: { rateLimit?: false } = {},
): Router {
  const router = Router();
  const open = cors({ origin: "*", methods: ["GET", "OPTIONS"] });

  const asMeta = (res: Response, body: unknown) => {
    res.setHeader("Cache-Control", "public, max-age=300");
    res.json(body);
  };
  const authServer: Handler = (_req, res) => asMeta(res, authorizationServerMetadata(urls()));
  const resource: Handler = (_req, res) => asMeta(res, protectedResourceMetadata(urls()));

  for (const path of [
    "/.well-known/oauth-authorization-server",
    `/.well-known/oauth-authorization-server${OAUTH_PATH}`,
    `${OAUTH_PATH}/metadata/authorization-server`,
  ]) {
    router.options(path, open);
    router.get(path, open, authServer);
  }
  for (const path of [
    "/.well-known/oauth-protected-resource",
    `/.well-known/oauth-protected-resource${MCP_PATH}`,
    `${OAUTH_PATH}/metadata/protected-resource`,
  ]) {
    router.options(path, open);
    router.get(path, open, resource);
  }

  const rl = options.rateLimit === false ? { rateLimit: false as const } : {};
  router.use(`${OAUTH_PATH}/authorize`, asHandler(authorizationHandler({ provider, ...rl })));
  router.use(`${OAUTH_PATH}/token`, asHandler(tokenHandler({ provider, ...rl })));
  router.use(
    `${OAUTH_PATH}/register`,
    asHandler(
      clientRegistrationHandler({
        clientsStore: provider.clientsStore,
        // A connector keeps its registration; secrets don't lapse under it.
        clientSecretExpirySeconds: 0,
        ...rl,
      }),
    ),
  );
  router.use(`${OAUTH_PATH}/revoke`, asHandler(revocationHandler({ provider, ...rl })));
  return router;
}

const describeSchema = z.object({ request: z.string().min(16).max(200) });
const decideSchema = z.object({
  request: z.string().min(16).max(200),
  approve: z.boolean(),
  /** Grant goals:write when the assistant asked for it. */
  allowWrite: z.boolean().default(false),
  /** Grant team access (managers only) when the assistant asked for it. */
  allowTeam: z.boolean().default(false),
});

export interface ConsentDeps {
  provider: McpOAuthProvider;
  /** The signed-in user (status decides whether they may connect anything). */
  loadUser: (req: Request) => Promise<ConsentUser | null>;
  audit: (entry: AuditInput) => Promise<void>;
}

/** Mount at /api/v1/oauth after the session middleware. */
export function buildOAuthConsentRouter(deps: ConsentDeps): Router {
  const router = Router();

  router.post("/requests/describe", requireAuth(), (req, res, next) => {
    void (async () => {
      try {
        const { request } = describeSchema.parse(req.body);
        res.setHeader("Cache-Control", "no-store");
        res.json(await deps.provider.describeRequest(request, await deps.loadUser(req)));
      } catch (err) {
        next(err);
      }
    })();
  });

  router.post("/requests/decide", requireAuth(), (req, res, next) => {
    void (async () => {
      try {
        const body = decideSchema.parse(req.body);
        const user = await deps.loadUser(req);
        if (!user) throw new HttpError(401, "unauthenticated", "Login required.");
        const out = await deps.provider.decideRequest(body.request, user, {
          approve: body.approve,
          allowWrite: body.allowWrite,
          allowTeam: body.allowTeam,
        });
        await deps.audit({
          orgId: user.orgId,
          actorUserId: user._id,
          actorRole: req.session?.role ?? null,
          action: body.approve ? "mcp.oauth_approve" : "mcp.oauth_deny",
          targetType: "mcp_oauth_grant",
          targetId: out.grant._id instanceof ObjectId ? out.grant._id.toHexString() : null,
          before: null,
          after: { client: out.grant.clientName, clientId: out.grant.clientId, scopes: out.grant.scopes },
          ip: req.ip ?? null,
          ua: req.get("user-agent") ?? null,
        });
        res.setHeader("Cache-Control", "no-store");
        res.json({ redirectTo: out.redirectTo });
      } catch (err) {
        next(err);
      }
    })();
  });

  return router;
}
