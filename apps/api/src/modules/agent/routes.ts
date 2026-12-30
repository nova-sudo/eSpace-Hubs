/**
 * /api/v1/agent — the agent behind the home page (browser session only).
 *
 *   POST /run          one run, streamed as AG-UI events (SSE)
 *   POST /tools/call   a card's button calling one of our tools
 *   POST /fill         a view's parts filled again, without the model: a filter was changed, or a pinned view opens
 *   GET  /opening      what Home opens with, when something changed
 *   GET, PUT /profile  what is remembered, the pinned views, and whether Home opens with news
 *   DELETE /memory(/:id) · POST /views · DELETE /views/:id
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
import { rehearse } from "../mcp/rehearse.js";
import { createMcpServer } from "../mcp/server.js";
import { managesTeam } from "../mcp/team-access.js";
import { isUserAllowed, scopesForAccess, type McpPrincipal } from "../mcp/tokens.js";
import { mongoMcpWrites } from "../mcp/writes.js";
import { appTools, viewSchema, type ViewBlock } from "./app-tools.js";
import { compose } from "./compose.js";
import type { AgentEvent } from "./events.js";
import { runInputSchema } from "./input.js";
import { openingFor, personData } from "./person-data.js";
import { forgetAll, mongoMemory, pinView, readProfile, setOpening, unpinView } from "./profile.js";
import { MODEL_IMAGE_BYTES } from "../mcp/open-file.js";
import { contextNote, systemPrompt } from "./prompt.js";
import { runAgent } from "./run.js";
import { openToolBox, type ToolBox } from "./tools.js";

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
      maxImageBytes: MODEL_IMAGE_BYTES,
    }),
    (name, args) => rehearse({ principal, data: mongoMcpData, writes: mongoMcpWrites, manager: mongoMcpManagerActions }, name, args),
  );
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
    const [box, memory] = await Promise.all([toolBoxFor(principal, req), mongoMemory(principal).list()]);
    toolBox = box;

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
        note: contextNote(input, new Date(), memory),
        sign: (call) =>
          createHmac("sha256", env.SESSION_SECRET)
            .update(JSON.stringify(["agent-approval", principal.userId, input.threadId, call.id, call.name, call.args]))
            .digest("base64url"),
        ...personData(mongoMcpData, mongoMcpManagerActions, principal, input.forwardedProps),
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

const hubSchema = z.string().min(1).max(40);
const fillSchema = z.object({ hub: hubSchema, timeZone: z.string().max(80).optional(), blocks: z.array(z.record(z.string(), z.unknown())).min(1).max(8) });

type Shown = { blocks: Array<Record<string, unknown>>; problem?: string };

/** Each part as the page draws it. One that no longer fits, or has nothing to show, says why. */
async function filledParts(req: Request, principal: McpPrincipal, hub: string, timeZone: string | undefined, blocks: unknown[]): Promise<Shown[]> {
  const toolBox = await toolBoxFor(principal, req);
  try {
    const one = viewSchema(hub).shape.blocks.element;
    const parts = blocks.map((b) => one.safeParse(b));
    const good = parts.flatMap((p) => (p.success ? [p.data as ViewBlock] : []));
    const { fill } = personData(mongoMcpData, mongoMcpManagerActions, principal, { hub, timeZone });
    const done = await compose(good, { fill, toolBox });
    let next = 0;
    return parts.map((p, from): Shown => {
      if (!p.success) return { blocks: [], problem: "This part can't be shown any more." };
      const { blocks: made, words } = done[next++]!;
      return made.length ? { blocks: made.map((b) => ({ ...b, from })) } : { blocks: [], problem: (words ?? "").replace(/^Left out [^:]*: /, "") };
    });
  } finally {
    await toolBox.close().catch(() => {});
  }
}

const fillHandler = async (req: Request, res: Response) => {
  const { hub, timeZone, blocks } = fillSchema.parse(req.body);
  res.json({ parts: await filledParts(req, await sessionPrincipal(req), hub, timeZone, blocks) });
};

const openingHandler = async (req: Request, res: Response) => {
  const hub = hubSchema.parse(req.query.hub);
  const principal = await sessionPrincipal(req);
  const { opening } = await readProfile(principal);
  const request = opening ? await openingFor(mongoMcpData, principal, hub, new Date()) : null;
  if (!request) return void res.json({ view: null });
  const parts = await filledParts(req, principal, hub, undefined, request.blocks);
  const kept = request.blocks.map((b, i) => ({ b, made: parts[i]!.blocks })).filter((p) => p.made.length > 0);
  const { title, lead } = request;
  res.json({ view: { title, lead, blocks: kept.flatMap((p, from) => p.made.map((x) => ({ ...x, from }))), request: { title, lead, blocks: kept.map((p) => p.b) } } });
};

const profileHandler = async (req: Request, res: Response) => res.json(await readProfile(req.session!));

const pinSchema = z.object({ hub: hubSchema, place: z.enum(["home", "overview"]), view: z.unknown() });
/** A pinned view is small: the parts as they were asked for. */
const MAX_PINNED = 40_000;

const pinHandler = async (req: Request, res: Response) => {
  const { hub, place, view } = pinSchema.parse(req.body);
  const { title, lead, blocks } = viewSchema(hub).parse(view);
  if (JSON.stringify(blocks).length > MAX_PINNED) throw new HttpError(413, "view_too_large", "This view is too large to pin.");
  res.status(201).json({ view: await pinView(req.session!, { hub, place, title, ...(lead ? { lead } : {}), blocks }) });
};

const done = (work: (req: Request) => Promise<unknown>) => async (req: Request, res: Response) => {
  await work(req);
  res.json({ ok: true });
};
const idOf = (req: Request) => z.string().min(1).max(64).parse(req.params.id);
const route = (handler: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) => void handler(req, res).catch(next);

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
agentRouter.post("/fill", callLimiter, body, route(fillHandler));
agentRouter.get("/opening", callLimiter, route(openingHandler));
agentRouter.get("/profile", route(profileHandler));
agentRouter.put("/profile", callLimiter, body, route(done((req) => setOpening(req.session!, z.object({ opening: z.boolean() }).parse(req.body).opening))));
agentRouter.delete("/memory", callLimiter, route(done((req) => forgetAll(req.session!))));
agentRouter.delete("/memory/:id", callLimiter, route(done((req) => mongoMemory(req.session!).remove(idOf(req)))));
agentRouter.post("/memory", callLimiter, body, route(async (req, res) => {
  // Undo of a line that was just forgotten.
  const kept = await mongoMemory(req.session!).add(z.object({ text: z.string().trim().min(1).max(200) }).parse(req.body).text);
  if (typeof kept === "string") throw new HttpError(409, "memory_full", kept);
  res.status(201).json({ memory: kept });
}));
agentRouter.post("/views", callLimiter, body, route(pinHandler));
agentRouter.delete("/views/:id", callLimiter, route(done((req) => unpinView(req.session!, idOf(req)))));
