/**
 * /api/v1/agent — the agent behind the home page (browser session only).
 *
 *   POST /run          one run, streamed as AG-UI events (SSE)
 *   POST /tools/call   a card's button calling one of our tools
 *   GET  /cards/:name  a card's HTML, for the sandboxed frame that shows it
 */

import { createHmac } from "node:crypto";
import express, { Router, type NextFunction, type Request, type RequestHandler, type Response } from "express";
import { z } from "zod";
import { env } from "../../config/env.js";
import { getUsersCollection } from "../../db/collections.js";
import { writeAudit } from "../../lib/audit.js";
import { logger } from "../../lib/logger.js";
import { HttpError } from "../../middleware/error-handler.js";
import { buildLimiter } from "../../middleware/rate-limit.js";
import { requireAuth } from "../../middleware/require-auth.js";
import { anthropicTurn } from "../ai/anthropic.js";
import { AI_UNCONFIGURED_CODE } from "../ai/unconfigured.js";
import { appMcpAgents } from "../mcp/agents-ai.js";
import { CARD_HTML } from "../mcp/cards.generated.js";
import { mongoMcpData } from "../mcp/data.js";
import { mongoMcpManagerActions } from "../mcp/manager-actions.js";
import { createMcpServer } from "../mcp/server.js";
import { managesTeam } from "../mcp/team-access.js";
import { isUserAllowed, scopesForAccess, type McpPrincipal } from "../mcp/tokens.js";
import { loggedSeries } from "../mcp/submissions.js";
import { mongoMcpWrites } from "../mcp/writes.js";
import { appTools } from "./app-tools.js";
import { arrangeFacts, checkArrangement, dayIn, type Arrangement } from "./arrange.js";
import type { AgentEvent } from "./events.js";
import { runInputSchema } from "./input.js";
import { contextNote, systemPrompt } from "./prompt.js";
import { runAgent, type GoalChart } from "./run.js";
import { actionTitles, openToolBox, type ToolBox } from "./tools.js";

/** The signed-in person, with everything they may do on the website. */
async function sessionPrincipal(req: Request): Promise<McpPrincipal> {
  const s = req.session!;
  const user = await getUsersCollection().then((c) => c.findOne({ _id: s.userId, orgId: s.orgId }));
  if (!user || !isUserAllowed(user)) throw new HttpError(403, "forbidden", "This account can't use the agent.");
  return {
    userId: s.userId,
    orgId: s.orgId,
    user,
    // No token here; the hourly AI budget is counted per this id, so per person.
    tokenId: s.userId,
    scopes: scopesForAccess(true, managesTeam(user)),
  };
}

function toolBoxFor(principal: McpPrincipal, req: Request): Promise<ToolBox> {
  const meta = { clientName: "eSpace Hubs web", ip: req.ip ?? null, ua: req.get("user-agent") ?? null };
  return openToolBox(
    createMcpServer(principal, mongoMcpData, meta, {
      audit: writeAudit,
      writes: mongoMcpWrites,
      agents: appMcpAgents,
      manager: mongoMcpManagerActions,
    }),
  );
}

async function goalTitles(principal: McpPrincipal): Promise<Map<string, string>> {
  const tree = await mongoMcpData.goalTree(principal);
  const titles = new Map<string, string>();
  for (const l1 of [...tree.l1s, ...tree.assigned]) {
    titles.set(l1.id, l1.title);
    for (const l2 of l1.l2s ?? []) titles.set(l2.id, l2.title);
  }
  return titles;
}

/** Every saved week a person can have on the page: years of them. */
const MAX_WEEKS = 200;

async function arrangementProblem(principal: McpPrincipal, a: Arrangement, timeZone: string | undefined): Promise<string | null> {
  const [tree, guided, snapshots] = await Promise.all([
    mongoMcpData.goalTree(principal),
    mongoMcpData.guided!(principal),
    mongoMcpData.listSnapshots(principal, MAX_WEEKS),
  ]);
  return checkArrangement(a, arrangeFacts(tree, guided, snapshots), dayIn(new Date(), timeZone));
}

/** More saves than a year of weekly entries with their corrections. */
const CHART_ENTRIES = 2000;

async function goalChart(principal: McpPrincipal, goalId: string): Promise<GoalChart | string> {
  const title = (await goalTitles(principal)).get(goalId);
  if (!title) return `The user has no goal with the id "${goalId}". Look it up with list_goals.`;
  const [spec, entries, files] = await Promise.all([
    mongoMcpData.goalSpec(principal, goalId),
    mongoMcpData.goalInputs(principal, goalId, CHART_ENTRIES),
    mongoMcpData.goalFiles(principal, goalId),
  ]);
  const series = loggedSeries(spec, entries, Date.now(), files);
  if (!series) return "Nothing was logged by hand for that goal. If it is measured automatically, try weekly_trend in arrange_page; otherwise say there is nothing to draw yet.";
  if (series.points.length < 2) return "Only one period has anything to draw. Say the number in words instead.";
  return { title, unit: series.measure, points: series.points };
}

/** What the person reads when a run fails. The detail goes to the log. */
function failure(err: unknown): { message: string; code: string } {
  const code = err instanceof HttpError ? err.code : "agent_failed";
  if (code === "ai_provider_rate_limited") return { code, message: "The agent is busy right now. Try again in a minute." };
  if (code === AI_UNCONFIGURED_CODE) return { code, message: "The agent isn't set up on this server yet. The pages in the menu still work." };
  return { code, message: "I couldn't finish that. Try again, or use the pages in the menu." };
}

/** Below the 30s after which Next's rewrite cuts off a silent upstream (see mcp/routes.ts). */
const KEEP_ALIVE_MS = 10_000;

async function runHandler(req: Request, res: Response, next: NextFunction): Promise<void> {
  let toolBox: ToolBox | null = null;
  let keepAlive: NodeJS.Timeout | undefined;
  try {
    const input = runInputSchema.parse(req.body);
    const principal = await sessionPrincipal(req);
    toolBox = await toolBoxFor(principal, req);

    const abort = new AbortController();
    res.on("close", () => abort.abort());
    res.status(200);
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders();
    res.socket?.setNoDelay(true);
    keepAlive = setInterval(() => res.write(": working\n\n"), KEEP_ALIVE_MS);
    const emit = (event: AgentEvent) => {
      if (!res.writableEnded && !res.destroyed) res.write(`data: ${JSON.stringify(event)}\n\n`);
    };

    try {
      await runAgent(input, {
        model: anthropicTurn,
        toolBox,
        appTools: appTools(input.forwardedProps.hub),
        system: systemPrompt(managesTeam(principal.user)),
        note: contextNote(input, new Date()),
        sign: (call) =>
          createHmac("sha256", env.SESSION_SECRET)
            .update(JSON.stringify(["agent-approval", principal.userId, input.threadId, call.id, call.name, call.args]))
            .digest("base64url"),
        goalTitles: () => goalTitles(principal),
        actionTitles: async () => actionTitles((await mongoMcpData.guided!(principal)).plan ?? null),
        goalChart: (goalId) => goalChart(principal, goalId),
        checkArrangement: (a) => arrangementProblem(principal, a, input.forwardedProps.timeZone),
        emit,
        signal: abort.signal,
      });
    } catch (err) {
      if (!abort.signal.aborted) {
        logger.error({ err: err instanceof Error ? err.message : String(err), reqId: req.id }, "[agent] run failed");
        emit({ type: "RUN_ERROR", ...failure(err) });
      }
    }
    res.end();
  } catch (err) {
    next(err);
  } finally {
    clearInterval(keepAlive);
    await toolBox?.close().catch(() => {});
  }
}

const callSchema = z.object({ name: z.string().min(1).max(100), arguments: z.record(z.string(), z.unknown()).default({}) });

async function callHandler(req: Request, res: Response, next: NextFunction): Promise<void> {
  let toolBox: ToolBox | null = null;
  try {
    const { name, arguments: args } = callSchema.parse(req.body);
    toolBox = await toolBoxFor(await sessionPrincipal(req), req);
    res.json(await toolBox.call(name, args));
  } catch (err) {
    next(err);
  } finally {
    await toolBox?.close().catch(() => {});
  }
}

function cardHandler(req: Request, res: Response, next: NextFunction): void {
  const name = String(req.params.name ?? "");
  if (!Object.hasOwn(CARD_HTML, name)) return next(new HttpError(404, "not_found", "No such card."));
  res.json({ html: CARD_HTML[name as keyof typeof CARD_HTML] });
}

const perUser = (req: Request) => `agent:${req.session!.userId.toHexString()}`;
const runLimiter = buildLimiter({ windowMs: 15 * 60 * 1000, max: 80, label: "agent", keyGenerator: perUser });
const callLimiter = buildLimiter({ windowMs: 60 * 1000, max: 120, label: "card", keyGenerator: perUser });
/** Same ceiling as the MCP endpoint: a card may carry a plan document. */
const body = express.json({ limit: "6mb" }) as unknown as RequestHandler;

export const agentRouter: Router = Router();
agentRouter.use(requireAuth());
agentRouter.post("/run", runLimiter, body, (req, res, next) => void runHandler(req, res, next));
agentRouter.post("/tools/call", callLimiter, body, (req, res, next) => void callHandler(req, res, next));
agentRouter.get("/cards/:name", cardHandler);
