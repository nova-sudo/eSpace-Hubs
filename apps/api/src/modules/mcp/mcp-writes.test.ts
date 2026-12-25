/**
 * MCP phase 2 write tools: the pure tree edits and reading checks, and the
 * tools through a real MCP client with the write layer stubbed in memory.
 */

import assert from "node:assert/strict";
import test from "node:test";
import { ObjectId } from "mongodb";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { GoalL1, User } from "../../db/types.js";
import { HttpError } from "../../middleware/error-handler.js";
import type { GoalTreeView, McpData } from "./data.js";
import { checkReading, loggingGuide } from "./logging.js";
import { rehearse } from "./rehearse.js";
import { createMcpServer } from "./server.js";
import type { McpPrincipal } from "./tokens.js";
import { addGoal, checkContextKeys, evidenceId, newGoalId, updateGoal } from "./tree-edit.js";
import type { McpWrites } from "./writes.js";

const base = (): GoalL1[] => [
  {
    id: "o1", code: "", title: "Delivery", description: "", rubric: "", weightage: 100, category: "eng",
    l2s: [{ id: "g1", code: "", title: "Ship", description: "", rubric: "", weightage: 100, priority: "", startDate: "", dueDate: "", category: "eng" }],
  },
];

const status = (err: unknown) => (err instanceof HttpError ? err.status : null);

// ─── pure edits ──────────────────────────────────────────────────────

test("newGoalId matches the web store's id shape", () => {
  assert.match(newGoalId(new Date("2026-12-21")), /^g-[0-9a-f]{7}-[0-9a-z]+$/);
});

test("addGoal adds an objective or a goal under one, inheriting category", () => {
  const a = addGoal(base(), { title: "Quality" }, "o2");
  assert.equal(a.level, "objective");
  assert.equal(a.l1s.length, 2);
  const b = addGoal(base(), { title: "Docs", parentId: "o1", dueDate: "2027-01-31" }, "g2");
  assert.equal(b.level, "goal");
  assert.deepEqual(b.l1s[0]!.l2s.map((g) => [g.id, g.category, g.dueDate]), [["g1", "eng", ""], ["g2", "eng", "2027-01-31"]]);
  assert.equal(base()[0]!.l2s.length, 1, "input is not mutated");
});

test("addGoal refuses a missing or shared parent", () => {
  assert.throws(() => addGoal(base(), { title: "x", parentId: "nope" }, "z"), (e) => status(e) === 404);
  assert.throws(() => addGoal(base(), { title: "x", parentId: "asg__root" }, "z"), (e) => status(e) === 403);
});

test("updateGoal changes only the given fields and reports what was there", () => {
  const out = updateGoal(base(), "g1", { title: "Ship v2", dueDate: "2027-02-01", description: undefined });
  assert.equal(out.level, "goal");
  assert.deepEqual(out.before, { title: "Ship", dueDate: "" });
  assert.equal(out.l1s[0]!.l2s[0]!.title, "Ship v2");
  assert.equal(out.l1s[0]!.l2s[0]!.weightage, 100);
});

test("updateGoal rejects goal-only fields on an objective, shared ids and empty patches", () => {
  assert.throws(() => updateGoal(base(), "o1", { dueDate: "2027-01-01" }), /Objectives have no dueDate/);
  assert.throws(() => updateGoal(base(), "asg_abc", { title: "x" }), /Shared goals/);
  assert.throws(() => updateGoal(base(), "g1", {}), /Nothing to change/);
  assert.throws(() => updateGoal(base(), "nope", { title: "x" }), /No goal with that id/);
});

test("evidenceId follows the web's kind-prefixed ids", () => {
  assert.equal(evidenceId("merged-pr", "!456"), "mr-456");
  assert.equal(evidenceId("ticket", "PROJ-42"), "ticket-PROJ-42");
});

// ─── reading checks ──────────────────────────────────────────────────

test("loggingGuide reads the tracker and its context questions", () => {
  const g = loggingGuide({
    widget: "COUNTER",
    manual: { prompt: "Talks given", unit: "talks", cadence: "monthly" },
    context: { required: true, questions: [{ id: "q1", prompt: "Which team?", kind: "text" }] },
  });
  assert.equal(g.loggable, true);
  assert.equal(g.valueShape, "amount");
  assert.equal(g.unit, "talks");
  assert.deepEqual(g.contextQuestions.map((q) => q.id), ["q1"]);
  assert.equal(loggingGuide({ widget: "MERGED_COUNT" }).loggable, false);
  assert.equal(loggingGuide({ widget: "MILESTONE" }).loggable, false);
  assert.equal(loggingGuide(null).tracker, null);
});

test("checkReading enforces each tracker's value shape", () => {
  assert.equal(checkReading(loggingGuide({ widget: "COUNTER" }), 2), 2);
  assert.throws(() => checkReading(loggingGuide({ widget: "COUNTER" }), 0));
  assert.equal(checkReading(loggingGuide({ widget: "SCALE" }), 4), 4);
  assert.throws(() => checkReading(loggingGuide({ widget: "SCALE" }), 6));
  assert.throws(() => checkReading(loggingGuide({ widget: "SCALE" }), 2.5));
  assert.equal(checkReading(loggingGuide({ widget: "FREE_TEXT" }), "  shipped  "), "shipped");
  assert.deepEqual(checkReading(loggingGuide({ widget: "BEFORE_AFTER" }), { baseline: 3, current: 5 }), { baseline: 3, current: 5 });
  assert.throws(() => checkReading(loggingGuide({ widget: "BEFORE_AFTER" }), 5));
  assert.throws(() => checkReading(loggingGuide({ widget: "MERGED_COUNT" }), 5), /automatically/);
});

test("a number sent as text is saved as a number, and nonsense is refused", () => {
  const check = (widget: string, v: unknown) => checkReading(loggingGuide({ widget }), v);
  assert.equal(check("SCALE", "3"), 3);
  assert.equal(check("COUNTER", "2.5"), 2.5);
  assert.equal(check("COUNTER", " 2 "), 2);
  assert.deepEqual(check("BEFORE_AFTER", { baseline: "3", current: "5.5" }), { baseline: 3, current: 5.5 });
  assert.deepEqual(check("BEFORE_AFTER", '{"baseline":3,"current":5}'), { baseline: 3, current: 5 });
  assert.deepEqual(check("INCIDENT_LOG", { severity: "p2", downtime: "40" }), { severity: "P2", downtime: 40 });
  assert.equal(check("FREE_TEXT", "3"), "3", "text stays text");
  for (const v of ["2.5", "6", "3/5", "good", "", " ", "NaN", "Infinity", "1e1", null, true, [3]]) assert.throws(() => check("SCALE", v), String(v));
  for (const v of ["0", "two", "2 hours", {}]) assert.throws(() => check("COUNTER", v), String(v));
});

test("what a person reads about logging never names a tool or a tracker's code", () => {
  for (const spec of [null, { widget: "MERGED_COUNT" }, { widget: "SCORECARD" }, { widget: "COUNTER", untrackable: { reason: "x" } }]) {
    const { loggable, reason } = loggingGuide(spec);
    assert.equal(loggable, false);
    assert.ok(reason);
    assert.doesNotMatch(reason!, /_|record|[A-Z]{4,}/);
  }
  assert.equal(loggingGuide({ widget: "SCALE" }).reason, null);
});

test("checkContextKeys only accepts the spec's question ids", () => {
  const spec = { context: { questions: [{ id: "q1" }, { id: "q2" }] } };
  checkContextKeys(spec, ["q1"]);
  assert.throws(() => checkContextKeys(spec, ["q3"]), /Valid ids: q1, q2/);
  assert.throws(() => checkContextKeys({}, ["q1"]), /no context questions/);
});

// ─── tools through a real client ────────────────────────────────────

function principalWith(scopes: McpPrincipal["scopes"]): McpPrincipal {
  return {
    userId: new ObjectId(),
    orgId: new ObjectId(),
    user: { status: "active", role: "dev", roles: ["dev"] } as unknown as User,
    tokenId: new ObjectId(),
    scopes,
  };
}

function setup(scopes: McpPrincipal["scopes"]) {
  let tree = base();
  const specs: Record<string, Record<string, unknown>> = {
    g1: { widget: "SCALE", context: { questions: [{ id: "team" }] } },
  };
  const calls: Array<[string, unknown]> = [];
  const view = (): GoalTreeView => ({ l1s: tree, assigned: [], updatedAt: null });
  const data = {
    goalTree: async () => view(),
    goalSpec: async (_p: McpPrincipal, id: string) => specs[id] ?? null,
    countUnreadNotifications: async () => 0,
  } as unknown as McpData;
  const writes: McpWrites = {
    async editTree(_p, edit) {
      const out = edit(tree);
      tree = out.l1s;
      calls.push(["editTree", out.audit]);
      return out.result;
    },
    async appendReading(_p, input) { calls.push(["appendReading", input]); return { id: "r1" }; },
    async upsertEvidence(_p, input) { calls.push(["upsertEvidence", input]); return { created: true }; },
    async putContext(_p, goalId, answers) { calls.push(["putContext", { goalId, answers }]); },
    async replaceTree(_p, l1s, archiveLabel) {
      calls.push(["replaceTree", { archiveLabel }]);
      const before = tree.length;
      tree = l1s;
      return { archived: Boolean(archiveLabel), replacedObjectives: before };
    },
    async removeTracker(_p, goalId) {
      calls.push(["removeTracker", goalId]);
      const had = Boolean(specs[goalId]);
      delete specs[goalId];
      return { deleted: had };
    },
    async saveTracker(_p, goalId, spec) {
      calls.push(["saveTracker", { goalId, spec }]);
      return { spec, replaced: false, approval: null, sentTo: null };
    },
  };
  const server = createMcpServer(principalWith(scopes), data, { clientName: null, ip: null, ua: null }, {
    now: () => new Date("2026-12-21T10:00:00Z"),
    audit: async () => {},
    writes,
  });
  return { server, calls, tree: () => tree };
}

async function connect(scopes: McpPrincipal["scopes"]) {
  const s = setup(scopes);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "t", version: "1" });
  await Promise.all([s.server.connect(b), client.connect(a)]);
  const call = async (name: string, args: Record<string, unknown>) => {
    const r = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: Array<{ text: string }> };
    return { isError: Boolean(r.isError), body: r.isError ? r.content[0]!.text : JSON.parse(r.content[0]!.text) };
  };
  return { ...s, client, call, close: () => Promise.all([client.close(), s.server.close()]) };
}

const WRITE_TOOLS = [
  "answer_goal_context", "create_goal", "delete_goal", "fill_period", "import_goals", "log_evidence",
  "record_reading", "remove_tracker", "save_tracker", "update_checklist", "update_goal",
];

test("a rehearsal runs the tool's own checks and saves nothing", async () => {
  const saved: string[] = [];
  const data = {
    goalTree: async () => ({ l1s: base(), assigned: [], updatedAt: null }),
    goalSpec: async (_p: McpPrincipal, id: string) => (id === "g1" ? { widget: "SCALE", context: { questions: [{ id: "team" }] } } : null),
    guided: async () => ({ plan: { status: "active", goals: [{ goalId: "g1", tier: "achieved", actions: [{ id: "a1", title: "x", due: null, doneAt: null }] }] } }),
  } as unknown as McpData;
  const note = (name: string) => async () => { saved.push(name); return {} as never; };
  const writes = Object.fromEntries(
    ["editTree", "appendReading", "putContext", "replaceTree", "removeTracker", "tickPlanAction", "upsertEvidence"].map((n) => [n, note(n)]),
  ) as unknown as McpWrites;
  const who = principalWith(["goals:read", "goals:write"]);
  const check = (name: string, args: Record<string, unknown>) =>
    rehearse({ principal: who, data, writes, now: () => new Date("2026-12-21T10:00:00Z") }, name, args);

  for (const [name, args] of [
    ["record_reading", { goal_id: "g1", value: "3" }],
    ["update_goal", { goal_id: "g1", title: "New" }],
    ["delete_goal", { goal_id: "g1" }],
    ["remove_tracker", { goal_id: "g1" }],
    ["tick_plan_action", { action_id: "a1" }],
    ["answer_goal_context", { goal_id: "g1", answers: { team: "Core" } }],
  ] as const) assert.equal(await check(name, args), null, name);

  for (const [name, args, why] of [
    ["record_reading", { goal_id: "g1", value: "good" }, /from 1 to 5/],
    ["record_reading", { goal_id: "nope", value: 3 }, /No goal/],
    ["record_reading", { goal_id: "g1", value: 3, date: "2027-03-01" }, /future/],
    ["record_reading", { goal_id: "g1" }, /value/],
    ["update_goal", { goal_id: "g1" }, /Nothing to change/],
    ["delete_goal", { goal_id: "nope" }, /No goal/],
    ["tick_plan_action", { action_id: "gone" }, /isn't in the plan/],
    ["answer_goal_context", { goal_id: "g1", answers: { nope: "x" } }, /Valid ids: team/],
    ["import_goals", { objectives: [{ title: "O", goals: [{ title: "G" }] }] }, /archive_label/],
  ] as const) assert.match((await check(name, args)) ?? "", why, `${name} ${JSON.stringify(args)}`);
  assert.deepEqual(saved, []);
});

test("read-only tokens don't see write tools; read-write tokens do", async () => {
  const ro = await connect(["goals:read"]);
  const roNames = (await ro.client.listTools()).tools.map((t) => t.name);
  for (const n of WRITE_TOOLS) assert.ok(!roNames.includes(n), n);
  await ro.close();

  const rw = await connect(["goals:read", "goals:write"]);
  const tools = (await rw.client.listTools()).tools;
  for (const n of WRITE_TOOLS) assert.ok(tools.some((t) => t.name === n), n);
  assert.equal(tools.find((t) => t.name === "update_goal")!.annotations?.readOnlyHint, false);
  const prompts = (await rw.client.listPrompts()).prompts.map((p) => p.name).sort();
  assert.deepEqual(prompts, [
    "catch_up", "check_and_fill", "evidence_sweep", "onboard_me", "plan_to_clear_goal", "prepare_my_review",
    "set_up_my_trackers", "start_new_cycle", "weekly_check_in",
  ]);
  await rw.close();
});

test("create_goal and update_goal edit the tree", async () => {
  const c = await connect(["goals:read", "goals:write"]);
  const created = await c.call("create_goal", { title: "Write docs", parent_id: "o1", due_date: "2027-01-31" });
  assert.equal(created.isError, false);
  assert.equal(created.body.created, "goal");
  assert.equal(c.tree()[0]!.l2s.length, 2);
  const upd = await c.call("update_goal", { goal_id: created.body.id, priority: "high" });
  assert.deepEqual(upd.body.changed, ["priority"]);
  assert.equal(c.tree()[0]!.l2s[1]!.priority, "high");
  const bad = await c.call("update_goal", { goal_id: "asg_x", title: "y" });
  assert.equal(bad.isError, true);
  await c.close();
});

test("record_reading checks the goal and its tracker before saving", async () => {
  const c = await connect(["goals:read", "goals:write"]);
  const ok = await c.call("record_reading", { goal_id: "g1", value: 4, date: "2026-12-20" });
  assert.equal(ok.isError, false);
  const saved = c.calls.find(([k]) => k === "appendReading")![1] as { value: unknown; ts: Date };
  assert.equal(saved.value, 4);
  assert.equal(saved.ts.toISOString(), "2026-12-20T12:00:00.000Z");
  assert.match((await c.call("record_reading", { goal_id: "g1", value: 9 })).body, /1 to 5/);
  assert.match((await c.call("record_reading", { goal_id: "nope", value: 1 })).body, /No goal/);
  assert.match((await c.call("record_reading", { goal_id: "g1", value: 3, date: "2027-03-01" })).body, /future/);
  await c.close();
});

test("log_evidence and answer_goal_context save through the write layer", async () => {
  const c = await connect(["goals:read", "goals:write"]);
  const ev = await c.call("log_evidence", { kind: "merged-pr", ref: "!77", title: "Add MCP", impact: "AI access" });
  assert.equal(ev.body.id, "mr-77");
  const ctx = await c.call("answer_goal_context", { goal_id: "g1", answers: { team: "Platform" } });
  assert.deepEqual(ctx.body.answered, ["team"]);
  const badCtx = await c.call("answer_goal_context", { goal_id: "g1", answers: { other: "x" } });
  assert.equal(badCtx.isError, true);
  assert.deepEqual(c.calls.map(([k]) => k), ["upsertEvidence", "putContext"]);
  await c.close();
});
