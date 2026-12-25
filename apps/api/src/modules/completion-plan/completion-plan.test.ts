/**
 * The Goal Completion Plan for the website (REQ-001.1): the same plan, by
 * the same rules, as the chat tools. A memory world stands in for Mongo.
 */

import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test from "node:test";
import express from "express";
import { ObjectId } from "mongodb";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { buildApp } from "../../app.js";
import type { GoalL1, Session, User } from "../../db/types.js";
import { errorHandler, HttpError } from "../../middleware/error-handler.js";
import type { GuidedView, McpData } from "../mcp/data.js";
import { createMcpServer } from "../mcp/server.js";
import type { McpPrincipal } from "../mcp/tokens.js";
import type { McpWrites } from "../mcp/writes.js";
import { buildCompletionPlanRouter } from "./routes.js";
import { createPlanService, type PlanStore } from "./service.js";

const NOW = new Date("2027-02-15T10:00:00Z");
const DONE_AT = new Date("2027-02-01T08:00:00Z");
const TIERS = { notAchieved: "None", achieved: "One a month", overAchieved: "Two a month", roleModel: "Others copy it" };
const COUNTER = { widget: "COUNTER", manual: { prompt: "Sessions", unit: "sessions", target: { op: ">=", value: 4 } }, tiers: TIERS };
const l2 = (id: string, title: string) => ({
  id, code: "", title, description: "", rubric: "", weightage: 50, priority: "" as const, startDate: "", dueDate: "2027-06-30", category: "",
});
const goals = (): GoalL1[] => [
  { id: "o1", code: "", title: "Growth", description: "", rubric: "", weightage: 100, category: "", l2s: [l2("a", "Mentoring"), l2("b", "Reviews")] },
];
const savedPlan = (): NonNullable<GuidedView["plan"]> => ({
  status: "active",
  goals: [{ goalId: "a", tier: "over_achieved", actions: [
    { id: "x1", title: "Run a session", due: "2027-03-01", doneAt: DONE_AT },
    { id: "x2", title: "Ask for feedback", due: null, doneAt: null },
  ] }],
});

interface World { l1s: GoalL1[]; specs: Record<string, Record<string, unknown>>; tiers: Record<string, string>; guided: GuidedView; beforeReplace?: () => void }

function world(over: Partial<World> = {}) {
  const w: World = { l1s: goals(), specs: { a: COUNTER, b: COUNTER }, tiers: {}, guided: {}, ...over };
  const data = {
    goalTree: async () => ({ l1s: w.l1s, assigned: [], updatedAt: null }),
    goalHealth: async () => ({
      groups: w.l1s.map((l1) => ({ l1, goals: l1.l2s.map((g) => ({
        id: g.id, title: g.title, status: "on-pace", variant: "manual", lastActivityAt: null, statusReason: null,
        tier: w.tiers[g.id] ? { tier: w.tiers[g.id] } : null,
      })) })),
    }),
    goalSpec: async (_p: unknown, id: string) => w.specs[id] ?? null,
    goalInputs: async () => [],
    goalContextAnswers: async () => ({}),
    goalDetail: async (_p: unknown, id: string) => ({
      goal: { id, title: id }, manager: null, ai: null, entryCount: 0,
      spec: { target: null, tiers: [{ key: "achieved", criterion: "One a month" }], source: null }, windows: [],
    }),
    listEvidence: async () => [],
    integrations: async () => [],
    // Copies, as a database would return.
    guided: async () => structuredClone(w.guided),
  } as unknown as McpData;
  const store: PlanStore = {
    replace: async (_who, plan, expected) => {
      w.beforeReplace?.();
      if (JSON.stringify(w.guided.plan) !== JSON.stringify(expected)) return false;
      w.guided = { ...w.guided, plan };
      return true;
    },
    tick: async (_who, id, doneAt) => {
      const a = w.guided.plan?.goals.flatMap((g) => g.actions).find((x) => x.id === id);
      if (!a) return null;
      a.doneAt = doneAt;
      return w.guided.plan!;
    },
  };
  const user = { status: "active", role: "dev", roles: ["dev"] } as unknown as User;
  const who = { userId: new ObjectId(), orgId: new ObjectId(), user };
  const service = createPlanService({ data, store, now: () => NOW });
  return { w, data, store, who, service };
}

async function chat({ w, data, who }: ReturnType<typeof world>) {
  const writes = {
    changePlan: async (_p, change) => { w.guided = { ...w.guided, plan: change(w.guided.plan) }; return w.guided.plan!; },
  } as Partial<McpWrites> as McpWrites;
  const principal = { ...who, tokenId: new ObjectId(), scopes: ["goals:read", "goals:write"] } as McpPrincipal;
  const server = createMcpServer(principal, data, { clientName: null, ip: null, ua: null }, { audit: async () => {}, writes, now: () => NOW });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "t", version: "1" });
  await Promise.all([server.connect(b), client.connect(a)]);
  return async (name: string, args: Record<string, unknown>) => {
    const r = (await client.callTool({ name, arguments: args })) as { content: Array<{ text: string }> };
    return JSON.parse(r.content[0]!.text);
  };
}

const refused = (status: number, code: string) => (err: unknown) =>
  err instanceof HttpError && err.status === status && err.code === code;
const planOf = (p: { goals: unknown }) => p.goals;

test("a plan saved in the chat reads the same on the page", async () => {
  const x = world();
  const call = await chat(x);
  const saved = await call("save_completion_plan", { goals: [{ goal_id: "a", tier: "over_achieved", actions: [
    { title: "Run a session", due: "2027-03-01", done: true }, { title: "Ask for feedback" },
  ] }] });
  const page = await x.service.read(x.who);
  assert.equal(page.status, "active");
  assert.deepEqual(planOf(page), planOf(saved));
});

test("no goals reads as an empty plan", async () => {
  const x = world({ l1s: [] });
  assert.deepEqual(await x.service.read(x.who), { status: "none", version: null, goals: [], candidates: [], unplannable: [] });
});

test("a goal that can't be planned is named, with the reason", async () => {
  const x = world({ specs: { a: COUNTER }, tiers: { a: "role_model" } });
  const page = await x.service.read(x.who);
  assert.deepEqual(page.candidates, []);
  assert.deepEqual(page.unplannable, [
    { goalId: "a", title: "Mentoring", reason: "top_tier" },
    { goalId: "b", title: "Reviews", reason: "no_levels" },
  ]);
});

test("levels kept only as numbers can be planned, in words", async () => {
  const ROUNDS = { widget: "REVIEW_ROUNDS", source: { provider: "combined", metric: "avg_rounds", window: "ytd" }, tiers: null,
    tierScale: { unit: "rounds", direction: "lower", achieved: 2, overAchieved: 1.5, roleModel: null } };
  const SHARE = { ...ROUNDS, tierScale: { unit: "%", direction: "higher", achieved: 80, overAchieved: 90, roleModel: 95 } };
  const x = world({ specs: { a: ROUNDS, b: SHARE }, tiers: { b: "achieved" } });
  const page = await x.service.read(x.who);
  assert.deepEqual(page.unplannable, []);
  assert.deepEqual(page.candidates.map((c) => c.targets), [
    [{ tier: "achieved", criterion: "2 rounds or less" }, { tier: "over_achieved", criterion: "1.5 rounds or less" }],
    [{ tier: "over_achieved", criterion: "90% or more" }, { tier: "role_model", criterion: "95% or more" }],
  ]);
  const draft = await x.service.draft(x.who, [{ goalId: "a", tier: "achieved" }]);
  assert.equal(draft.goals[0]!.actions[0]!.title, "Reach: 2 rounds or less");
});

test("written levels win over the numbers, and a scorecard's numbers are not levels", async () => {
  const scale = { unit: "sessions", direction: "higher", achieved: 5, overAchieved: 6, roleModel: 7 };
  const x = world({ specs: { a: { ...COUNTER, tierScale: scale }, b: { widget: "SCORECARD", tierScale: scale } } });
  const page = await x.service.read(x.who);
  assert.equal(page.candidates[0]!.targets[0]!.criterion, "One a month");
  assert.deepEqual(page.unplannable.map((g) => [g.goalId, g.reason]), [["b", "no_levels"]]);
});

test("a deleted goal leaves the plan", async () => {
  const x = world({ guided: { plan: savedPlan() } });
  x.w.l1s[0]!.l2s = [l2("b", "Reviews")];
  const page = await x.service.read(x.who);
  assert.equal(page.status, "none");
  assert.deepEqual(page.goals, []);
});

test("drafting stores nothing and keeps the actions of a goal whose tier is unchanged", async () => {
  const x = world({ guided: { plan: savedPlan() } });
  const draft = await x.service.draft(x.who, [{ goalId: "a", tier: "over_achieved" }, { goalId: "b", tier: "achieved" }]);
  assert.deepEqual(draft.goals[0]!.actions.map((a) => [a.id, a.done]), [["x1", true], ["x2", false]]);
  assert.deepEqual(draft.goals[1]!.actions.map((a) => a.title), ["Reach: One a month", "Star work that proves it"]);
  assert.deepEqual(x.w.guided.plan, savedPlan());
});

test("a tier the goal can't aim for is refused by name", async () => {
  const x = world({ tiers: { a: "over_achieved" } });
  await assert.rejects(x.service.draft(x.who, [{ goalId: "a", tier: "achieved" }]), (err: unknown) =>
    refused(400, "validation_error")(err) && /"Mentoring" can't aim for that tier/.test((err as Error).message));
});

test("an action already done stays done with its original date", async () => {
  const x = world({ guided: { plan: savedPlan() } });
  const { version } = await x.service.read(x.who);
  await x.service.save(x.who, [{ goalId: "a", tier: "role_model", actions: [{ id: "x1", title: "Reworded", due: null }] }], version);
  assert.deepEqual(x.w.guided.plan, {
    status: "active",
    goals: [{ goalId: "a", tier: "role_model", actions: [{ id: "x1", title: "Reworded", due: null, doneAt: DONE_AT }] }],
  });
});

test("a save based on an old plan is refused and overwrites nothing", async () => {
  const x = world({ guided: { plan: savedPlan() } });
  const { version } = await x.service.read(x.who);
  await x.service.tick(x.who, "x2", true);
  const before = structuredClone(x.w.guided.plan);
  await assert.rejects(x.service.save(x.who, [{ goalId: "a", tier: "achieved", actions: [{ title: "Mine" }] }], version), refused(409, "plan_changed"));
  assert.deepEqual(x.w.guided.plan, before);
});

test("a change that lands while saving is not overwritten", async () => {
  const x = world({ guided: { plan: savedPlan() } });
  const { version } = await x.service.read(x.who);
  const theirs = { ...savedPlan(), status: "draft" as const };
  x.w.beforeReplace = () => { x.w.guided = { plan: theirs }; };
  await assert.rejects(x.service.save(x.who, [{ goalId: "a", tier: "achieved", actions: [{ title: "Mine" }] }], version), refused(409, "plan_changed"));
  assert.deepEqual(x.w.guided.plan, theirs);
});

test("the version a save returns works for the next save", async () => {
  const x = world();
  const goal = { goalId: "a", tier: "achieved" as const, actions: [{ title: "One" }] };
  const first = await x.service.save(x.who, [goal], null);
  const second = await x.service.save(x.who, [goal], first.version);
  assert.equal((await x.service.read(x.who)).version, second.version);
});

test("someone else's goal can't be saved", async () => {
  const x = world();
  await assert.rejects(x.service.save(x.who, [{ goalId: "zz", tier: "achieved", actions: [{ title: "x" }] }], null), refused(404, "not_found"));
  assert.equal(x.w.guided.plan, undefined);
});

test("a tick on the page shows in the chat, and its version still saves", async () => {
  const x = world({ guided: { plan: savedPlan() } });
  const call = await chat(x);
  const { version } = await x.service.tick(x.who, "x2", true);
  const inChat = await call("open_process", { process: "plan" });
  assert.deepEqual(inChat.process.plan.goals[0].actions.map((a: { done: boolean }) => a.done), [true, true]);
  assert.equal((await x.service.read(x.who)).version, version);
});

test("ticking an action that is gone is refused", async () => {
  const x = world({ guided: { plan: savedPlan() } });
  await assert.rejects(x.service.tick(x.who, "gone", true), refused(404, "not_found"));
});

// ─── over HTTP ───────────────────────────────────────────────────────

async function serve(app: express.Application) {
  const server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const send = async (method: string, path: string, body?: unknown) => {
    const res = await fetch(base + path, { method, headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: res.status, body: (await res.json()) as any };
  };
  return { send, close: () => new Promise((r) => server.close(r)) };
}

async function page(x: ReturnType<typeof world>) {
  const app = express();
  app.use(express.json() as express.RequestHandler);
  app.use((req: express.Request, _res: express.Response, next: express.NextFunction) => {
    req.session = { userId: x.who.userId, orgId: x.who.orgId, role: "dev", totpVerified: true, totpEnrolled: true } as unknown as Session;
    next();
  });
  app.use("/plan", buildCompletionPlanRouter({ service: x.service, loadUser: async () => x.who.user }));
  app.use(errorHandler);
  return serve(app);
}

test("draft, save and tick over HTTP", async () => {
  const x = world();
  const srv = await page(x);
  try {
    const draft = await srv.send("POST", "/plan/draft", { targets: [{ goalId: "a", tier: "achieved" }] });
    assert.equal(draft.status, 200);
    const saved = await srv.send("PUT", "/plan", { baseVersion: null, goals: draft.body.goals.map(
      (g: { goalId: string; tier: string; actions: unknown }) => ({ goalId: g.goalId, tier: g.tier, actions: g.actions })) });
    assert.equal(saved.status, 200);
    const ticked = await srv.send("PATCH", `/plan/actions/${saved.body.goals[0].actions[0].id}`, { done: true });
    assert.equal(ticked.status, 200);
    const read = await srv.send("GET", "/plan");
    assert.equal(read.body.goals[0].actions[0].done, true);
    assert.equal(read.body.version, ticked.body.version);
  } finally {
    await srv.close();
  }
});

test("a plan over the limits, or with a bad title or date, is refused with the field", async () => {
  const x = world();
  const srv = await page(x);
  const save = (actions: unknown[]) => srv.send("PUT", "/plan", { baseVersion: null, goals: [{ goalId: "a", tier: "achieved", actions }] });
  try {
    for (const [actions, field] of [
      [[{ title: "   " }], "title"],
      [[{ title: "t".repeat(301) }], "title"],
      [[{ title: "x", due: "2027-02-31" }], "due"],
      [Array.from({ length: 21 }, () => ({ title: "x" })), "actions"],
    ] as Array<[unknown[], string]>) {
      const res = await save(actions);
      assert.equal(res.status, 400, field);
      assert.match(JSON.stringify(res.body.error.details), new RegExp(field));
    }
    const many = Array.from({ length: 51 }, (_, i) => ({ goalId: `g${i}`, tier: "achieved", actions: [{ title: "x" }] }));
    assert.equal((await srv.send("PUT", "/plan", { baseVersion: null, goals: many })).status, 400);
    assert.equal((await srv.send("PUT", "/plan", { goals: [{ goalId: "a", tier: "achieved", actions: [{ title: "x" }] }] })).status, 400, "baseVersion is required");
    assert.equal(x.w.guided.plan, undefined);
  } finally {
    await srv.close();
  }
});

test("signed out, every plan route is refused", async () => {
  const srv = await serve(buildApp());
  try {
    for (const [method, path] of [["GET", ""], ["POST", "/draft"], ["PUT", ""], ["PATCH", "/actions/x1"]] as const) {
      assert.equal((await srv.send(method, `/api/v1/completion-plan${path}`, method === "GET" ? undefined : {})).status, 401, `${method} ${path}`);
    }
  } finally {
    await srv.close();
  }
});
