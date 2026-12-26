/**
 * Express app builder. Returns a configured Application — does NOT call
 * `.listen()`. Keeping the build pure makes it trivial to mount the same
 * app inside a test runner with supertest in M-later milestones.
 *
 * Middleware order matters here:
 *
 *   1. requestId        — every subsequent log line gets reqId
 *   2. helmet           — security headers as early as possible
 *   3. cors             — preflight before anything else parses bodies
 *   4. cookie-parser    — required by session middleware (M2.3+)
 *   5. companionProxy   — MUST precede the body parsers; it pipes the
 *                          raw request stream to the user's companion
 *   6. body parsers     — JSON only (no multipart by default)
 *   7. pino-http        — request logging with reqId already attached
 *   8. routes
 *   9. notFoundHandler  — synthesises a 404 for unmatched paths
 *  10. errorHandler     — final 4-arg handler shapes errors as JSON
 */

import express, { type Application, type RequestHandler } from "express";
import helmet from "helmet";
import cors from "cors";
import cookieParser from "cookie-parser";
import { pinoHttp } from "pino-http";

import { env, isDev } from "./config/env.js";
import { logger } from "./lib/logger.js";
import { requestId } from "./middleware/request-id.js";
import { companionProxy } from "./middleware/companion-proxy.js";
import { errorHandler, HttpError, notFoundHandler } from "./middleware/error-handler.js";
import { sessionMiddleware } from "./middleware/session.js";
import { healthRouter } from "./modules/health/routes.js";
import { authRouter } from "./modules/auth/routes.js";
import { aiRouter } from "./modules/ai/routes.js";
import { agentRouter } from "./modules/agent/routes.js";
import { goalsRouter } from "./modules/goals/routes.js";
import { goalSpecsRouter } from "./modules/goal-specs/routes.js";
import { goalSpecMetaRouter } from "./modules/goal-spec-meta/routes.js";
import { goalContextRouter } from "./modules/goal-context/routes.js";
import { goalLocksRouter } from "./modules/goal-locks/routes.js";
import { reviewPacketsRouter } from "./modules/review-packets/routes.js";
import { goalInputsRouter } from "./modules/goal-inputs/routes.js";
import { snapshotsRouter } from "./modules/snapshots/routes.js";
import { gradingVerdictsRouter } from "./modules/grading-verdicts/routes.js";
import { evidenceRouter } from "./modules/evidence/routes.js";
import { goalEvidenceRouter } from "./modules/goal-evidence/routes.js";
import { integrationsRouter } from "./modules/integrations/routes.js";
import { migrateRouter } from "./modules/migrate/routes.js";
import { hubsRouter } from "./modules/hubs/routes.js";
import { hubConfigsRouter } from "./modules/hub-configs/routes.js";
import { onboardingRouter } from "./modules/onboarding/routes.js";
import { adminRouter } from "./modules/admin/routes.js";
import { managerRouter } from "./modules/manager/routes.js";
import { myReportsRouter } from "./modules/my-reports/routes.js";
import { myManagerNotesRouter } from "./modules/my-manager-notes/routes.js";
import { notificationsRouter } from "./modules/notifications/routes.js";
import { goalClaimsRouter } from "./modules/goal-claims/routes.js";
import { goalVerdictsRouter } from "./modules/goal-verdicts/routes.js";
import { tierPoliciesRouter } from "./modules/tier-policies/routes.js";
import { assignedGoalsRouter } from "./modules/assigned-goals/routes.js";
import { completionPlanRouter } from "./modules/completion-plan/routes.js";
import { companionRouter } from "./modules/companion/routes.js";
import { githubLinksRouter } from "./modules/github-links/routes.js";
import {
  mcpOAuthConsentRouter,
  mcpOAuthPublicRouter,
  mcpRouter,
  mcpTokensRouter,
} from "./modules/mcp/routes.js";

/**
 * Cast a connect-style middleware to Express's RequestHandler. helmet,
 * cookie-parser, body-parser, and pino-http all declare their middleware
 * with Node's bare `IncomingMessage` / `ServerResponse` types (or
 * `connect.NextHandleFunction`), which Express 4's tightened `app.use`
 * overload no longer accepts directly. Functionally identical at
 * runtime — this just realigns the types.
 */
const mw = (m: unknown): RequestHandler => m as RequestHandler;

export function buildApp(): Application {
  const app = express();

  // Trust the first proxy in dev so X-Forwarded-* is honoured when the
  // Next.js rewrite proxies /api/v1/* on :3000 → :4000. Keep at 1 in
  // prod and adjust per deploy topology.
  app.set("trust proxy", 1);
  app.disable("x-powered-by");

  app.use(requestId);

  app.use(
    mw(
      helmet({
        // Cross-Origin Resource Policy gets in the way of the dev-mode
        // proxy. Helmet's defaults are fine for a JSON API otherwise.
        crossOriginResourcePolicy: { policy: "cross-origin" },
      }),
    ),
  );

  // MCP sign-in (OAuth): discovery, authorize, token, register, revoke.
  // Before the CORS policy below — AI platforms call these from their own
  // servers and browser-based MCP clients from any origin. The handlers
  // parse their own bodies and set their own (open, credential-less) CORS.
  app.use(mcpOAuthPublicRouter);

  app.use(
    cors({
      origin: (origin, cb) => {
        // Same-origin (no Origin header) is always allowed.
        if (!origin) return cb(null, true);
        if (env.CORS_ALLOWED_ORIGINS.includes(origin)) return cb(null, true);
        // A bare Error here would be laundered by errorHandler into an
        // anonymous 500 "An unexpected error occurred." — which is how a
        // misconfigured CORS_ALLOWED_ORIGINS used to present as a
        // mystery server fault with no mention of CORS anywhere the
        // caller could see it. Name the failure so the response says
        // what's actually wrong and which origin was rejected.
        cb(
          new HttpError(
            403,
            "cors_origin_not_allowed",
            `Origin ${origin} is not in CORS_ALLOWED_ORIGINS for this deployment.`,
          ),
        );
      },
      credentials: true,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    }),
  );

  app.use(mw(cookieParser(env.SESSION_SECRET)));

  // Companion routing. Mounted here — after cookie-parser, BEFORE the
  // body parsers — because it pipes the raw request stream to the
  // user's companion tunnel; `express.json()` would consume that stream
  // first and the companion would receive an empty body. Requests that
  // aren't companion-bound (the overwhelming majority) fall straight
  // through to the parsers below. See middleware/companion-proxy.ts.
  app.use(companionProxy());

  // The MCP endpoint and the agent read their own bodies (they may carry a
  // plan document), after their rate limits: see modules/mcp/routes.ts and
  // modules/agent/routes.ts.
  const jsonBody = mw(express.json({ limit: "1mb" }));
  app.use((req, res, next) => (/^\/api\/v1\/(mcp\/?$|agent\/)/i.test(req.path) ? next() : jsonBody(req, res, next)));
  app.use(mw(express.urlencoded({ extended: false, limit: "1mb" })));

  app.use(
    mw(
      pinoHttp({
        logger,
        genReqId: (req) => (req as { id?: string }).id ?? "unknown",
        // Don't log healthz at info level — it's noisy under k8s probes.
        customLogLevel: (req, res, err) => {
          if (err) return "error";
          if (req.url?.startsWith("/healthz")) return "trace";
          if (res.statusCode >= 500) return "error";
          if (res.statusCode >= 400) return "warn";
          return isDev ? "debug" : "info";
        },
      }),
    ),
  );

  // Resolve session from the signed cookie BEFORE any route runs, so
  // controllers can read `req.session` without each one repeating the
  // lookup. Doesn't gate access — that's `requireAuth`'s job.
  app.use((req, res, next) => {
    sessionMiddleware(req, res, next).catch(next);
  });

  // ─── routes ────────────────────────────────────────────────────────
  // Health is unversioned — it's infra, not API contract.
  app.use(healthRouter);

  // /api/v1/* — versioned API surface.
  app.use("/api/v1/auth", authRouter);
  app.use("/api/v1/ai", aiRouter);
  // The agent behind the home page (AG-UI event stream, session cookie).
  app.use("/api/v1/agent", agentRouter);
  app.use("/api/v1/goals", goalsRouter);
  app.use("/api/v1/goal-specs", goalSpecsRouter);
  app.use("/api/v1/goal-spec-meta", goalSpecMetaRouter);
  app.use("/api/v1/goal-context", goalContextRouter);
  app.use("/api/v1/goal-locks", goalLocksRouter);
  app.use("/api/v1/completion-plan", completionPlanRouter);
  app.use("/api/v1/review-packets", reviewPacketsRouter);
  app.use("/api/v1/goal-inputs", goalInputsRouter);
  app.use("/api/v1/snapshots", snapshotsRouter);
  app.use("/api/v1/grading-verdicts", gradingVerdictsRouter);
  app.use("/api/v1/evidence", evidenceRouter);
  // Evidence FILES (GridFS) attached to a goal period — distinct from
  // /evidence, which stars links to existing artifacts.
  app.use("/api/v1/goal-evidence", goalEvidenceRouter);
  app.use("/api/v1/integrations", integrationsRouter);
  app.use("/api/v1/migrate", migrateRouter);
  app.use("/api/v1/hubs", hubsRouter);
  app.use("/api/v1/hub-configs", hubConfigsRouter);
  app.use("/api/v1/onboarding", onboardingRouter);
  app.use("/api/v1/admin", adminRouter);
  app.use("/api/v1/manager", managerRouter);
  // A team lead's own minimal read of their direct reports, authorised by the
  // managerId link alone — no manager-hub capability. See the module header.
  app.use("/api/v1/my-reports", myReportsRouter);
  // A report's read of the 1:1 notes their manager shared with them.
  app.use("/api/v1/my-manager-notes", myManagerNotesRouter);
  app.use("/api/v1/notifications", notificationsRouter);
  app.use("/api/v1/goal-verdicts", goalVerdictsRouter);
  // What someone says about an automatic number, for their manager to confirm.
  app.use("/api/v1/goal-claims", goalClaimsRouter);
  app.use("/api/v1/tier-policies", tierPoliciesRouter);
  app.use("/api/v1/assigned-goals", assignedGoalsRouter);
  app.use("/api/v1/companion", companionRouter);
  // Tracker periods published to GitHub as issues (claim-first, read back hourly).
  app.use("/api/v1/github-links", githubLinksRouter);
  // MCP endpoint (bearer token) + its token management (session).
  app.use("/api/v1/mcp", mcpRouter);
  app.use("/api/v1/mcp-tokens", mcpTokensRouter);
  // The website's consent page for MCP sign-in (session).
  app.use("/api/v1/oauth", mcpOAuthConsentRouter);

  // ─── tail handlers ─────────────────────────────────────────────────
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
