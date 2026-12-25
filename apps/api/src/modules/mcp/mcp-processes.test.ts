/**
 * Guided processes: where the user stands (from their real data), and the
 * writes the steps use, run through a real client with memory stubs.
 */

import assert from "node:assert/strict";
import test from "node:test";
import { ObjectId } from "mongodb";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { GoalL1, User } from "../../db/types.js";
import type { EvidenceView, GuidedView, IntegrationView, McpData } from "./data.js";
import type { ProcessDetail, ProcessId } from "./process-model.js";
import { createMcpServer } from "./server.js";
import type { McpPrincipal } from "./tokens.js";
import type { McpWrites } from "./writes.js";

const NOW = new Date("2027-02-15T10:00:00Z");
const TIERS = { notAchieved: "None", achieved: "One a month", overAchieved: "Two a month", roleModel: "Others copy it" };
const l2 = (id: string, title: string, dueDate = "2027-06-30") => ({
  id, code: "", title, description: "What it is", rubric: "", weightage: 50, priority: "" as const, startDate: "", dueDate, category: "",
});
const goals = (): GoalL1[] => [
  { id: "o1", code: "", title: "Growth", description: "", rubric: "", weightage: 100, category: "", l2s: [l2("a", "Mentoring"), l2("b", "PDP")] },
];
const COUNTER = { widget: "COUNTER", manual: { prompt: "Sessions", unit: "sessions", target: { op: ">=", value: 4 } }, tiers: TIERS };
const PLAN = {
  widget: "COMPOSED", approval: { status: "pending" }, tiers: TIERS,
  composed: { cadence: "monthly", cycleStart: "2026-12-01", cycleEnd: "2027-03-31" },
  fields: [{ id: "x", kind: "checkbox", label: "Done" }],
};
const row = (over: Partial<IntegrationView> = {}): IntegrationView => ({
  providerId: "github", account: "sample-dev", connectedAt: "2027-01-01T00:00:00.000Z", lastUsedAt: null, lastError: null, ...over,
});
const star = (id: string, over: Partial<EvidenceView> = {}): EvidenceView => ({
  id, kind: "merged-pr", ref: "!1", title: id, date: "2027-02-01", impact: "", starredAt: "2027-02-01T00:00:00.000Z", ...over,
});

interface World {
  l1s: GoalL1[];
  specs: Record<string, Record<string, unknown>>;
  status: Record<string, string>;
  evidence: EvidenceView[];
  integrations: IntegrationView[];
  guided: GuidedView;
  tested: string[];
  role: string;
}

async function connect(over: Partial<World> = {}, scopes: McpPrincipal["scopes"] = ["goals:read", "goals:write"]) {
  const w: World = { l1s: goals(), specs: {}, status: {}, evidence: [], integrations: [], guided: {}, tested: [], role: "dev", ...over };
  const data = {
    goalTree: async () => ({ l1s: w.l1s, assigned: [], updatedAt: null }),
    goalHealth: async () => ({
      groups: w.l1s.map((l1) => ({ l1, goals: l1.l2s.map((g) => ({ id: g.id, title: g.title, status: w.status[g.id] ?? "on-pace", variant: "manual", tier: null, lastActivityAt: null, statusReason: null })) })),
    }),
    goalSpec: async (_p: unknown, id: string) => w.specs[id] ?? null,
    goalInputs: async () => [],
    goalContextAnswers: async () => ({}),
    goalDetail: async (_p: unknown, id: string) => ({
      goal: { id, title: id }, manager: null, ai: null, entryCount: 0,
      spec: { target: { op: ">=", value: 4, period: null }, tiers: [{ key: "achieved", criterion: "One a month" }], source: null },
      windows: id === "a" ? [{ key: "q1", label: "Q1", total: 1, unit: "sessions", entries: 1 }] : [],
    }),
    listEvidence: async () => w.evidence,
    integrations: async () => w.integrations,
    guided: async () => w.guided,
  } as unknown as McpData;
  const writes = {
    linkEvidence: async (_p, items) => items.filter((i) => {
      const e = w.evidence.find((x) => x.id === i.id);
      if (e) Object.assign(e, i.goalIds ? { goalIds: i.goalIds } : {}, i.impact !== undefined ? { impact: i.impact } : {});
      return e;
    }).map((i) => i.id),
    changePlan: async (_p, change) => {
      w.guided = { ...w.guided, plan: change(w.guided.plan) };
      return w.guided.plan!;
    },
    saveGuided: async (_p, { tools, skip }) => {
      w.guided = {
        ...w.guided,
        ...(tools ? { tools } : {}),
        ...(skip ? { skipped: { ...w.guided.skipped, [skip]: NOW } } : {}),
      };
    },
    tickPlanAction: async (_p, id, doneAt) => {
      const a = w.guided.plan?.goals.flatMap((g) => g.actions).find((x) => x.id === id);
      if (a) a.doneAt = doneAt;
      return Boolean(a);
    },
    testIntegration: async (_p, id) => {
      w.tested.push(id);
      const i = w.integrations.find((x) => x.providerId === id)!;
      Object.assign(i, id === "jira" ? { lastError: "jira 401" } : { lastUsedAt: NOW.toISOString(), lastError: null });
    },
  } as Partial<McpWrites> as McpWrites;
  const principal = {
    userId: new ObjectId(), orgId: new ObjectId(), tokenId: new ObjectId(), scopes,
    user: { status: "active", role: w.role, roles: [w.role] } as unknown as User,
  } as McpPrincipal;
  const server = createMcpServer(principal, data, { clientName: null, ip: null, ua: null }, { audit: async () => {}, writes, now: () => NOW });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "t", version: "1" });
  await Promise.all([server.connect(b), client.connect(a)]);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: Array<{ text: string }> };
    return { isError: Boolean(r.isError), text: r.content[0]!.text, body: r.isError ? null : JSON.parse(r.content[0]!.text) };
  };
  const open = async (process: ProcessId) => (await call("open_process", { process })).body.process as ProcessDetail;
  const states = async (process: ProcessId) => (await open(process)).steps.map((s) => s.state);
  return { w, client, call, open, states };
}

test("process tools need a read-and-write token", async () => {
  const c = await connect({}, ["goals:read"]);
  const names = (await c.client.listTools()).tools.map((t) => t.name);
  for (const n of ["open_process", "update_process", "link_evidence", "save_completion_plan", "check_integrations"]) assert.ok(!names.includes(n), n);
});

test("the list says how far each process is and what is next", async () => {
  const c = await connect({ l1s: [] });
  const { body } = await c.call("open_process");
  assert.equal(body.process, null);
  assert.deepEqual(body.processes.map((p: { id: string; done: number; now: string }) => [p.id, p.done, p.now]), [
    ["connect", 0, "Choose your tools"],
    ["goals", 0, "Add your goals"],
    ["evidence", 1, "Pick your best work"],
    ["plan", 0, "Choose where each goal should end"],
  ]);
});

test("connect: choose, sign in, test, and a refused sign-in is named", async () => {
  const c = await connect();
  assert.deepEqual((await c.open("connect")).connect!.tools.map((t) => t.id), ["github", "gitlab", "jira"]);
  await c.call("update_process", { process: "connect", tools: ["github", "jira"] });
  assert.deepEqual(await c.states("connect"), ["done", "now", "later"]);
  c.w.integrations = [row(), row({ providerId: "jira" })];
  assert.deepEqual(await c.states("connect"), ["done", "done", "now"]);
  const { body } = await c.call("check_integrations");
  assert.deepEqual(c.w.tested.sort(), ["github", "jira"]);
  assert.deepEqual(body.tools.map((t: { id: string; works: boolean }) => [t.id, t.works]), [["github", true], ["jira", false]]);
  const p = await c.open("connect");
  assert.equal(p.steps[2]!.note, "Jira isn't working");
  assert.match(p.connect!.settingsUrl, /\/dev\/settings\?tab=integrations$/);
  c.w.integrations[1] = row({ providerId: "jira", lastUsedAt: NOW.toISOString() });
  assert.deepEqual(await c.states("connect"), ["done", "done", "done"]);
});

test("an answer other than a refusal still means the sign-in works, and an old success doesn't survive reconnecting", async () => {
  const c = await connect({ integrations: [row({ lastError: "github 404" })] });
  assert.equal((await c.open("connect")).connect!.tools[0]!.works, true);
  c.w.integrations = [row({ lastUsedAt: "2026-12-01T00:00:00.000Z" })];
  assert.equal((await c.open("connect")).connect!.tools[0]!.works, null);
});

test("goals: each step follows the real plan", async () => {
  const c = await connect({ l1s: [] });
  assert.deepEqual(await c.states("goals"), ["now", "later", "later", "later"]);
  c.w.l1s = goals();
  c.w.l1s[0]!.weightage = 90;
  assert.deepEqual(await c.states("goals"), ["done", "now", "later", "later"]);
  c.w.l1s[0]!.weightage = 100;
  assert.deepEqual(await c.states("goals"), ["done", "done", "now", "later"]);
  c.w.specs = { a: { ...COUNTER, context: { required: true, questions: [{ id: "who", prompt: "Who?", kind: "text" }] } }, b: PLAN };
  const p = await c.open("goals");
  assert.deepEqual(p.steps.map((s) => s.state), ["done", "done", "done", "now"]);
  assert.deepEqual(p.goals!.questions, ["a"]);
  assert.deepEqual(p.notes, ["1 tracker is waiting for approval."]);
});

test("skipping moves on, for a month, and only for real steps", async () => {
  const c = await connect({ l1s: [] });
  assert.equal((await c.call("update_process", { process: "goals", skip: "add" })).isError, false);
  assert.deepEqual(await c.states("goals"), ["skipped", "now", "later", "later"]);
  c.w.guided = { skipped: { "goals:add": new Date("2027-01-01") } };
  assert.equal((await c.states("goals"))[0], "now");
  assert.equal((await c.call("update_process", { process: "goals", skip: "$where" })).isError, true);
  assert.equal((await c.call("update_process", { process: "goals" })).isError, true);
});

test("evidence: log, pick, match, impact", async () => {
  const c = await connect({ status: { a: "behind" } });
  assert.deepEqual(await c.states("evidence"), ["now", "later", "later", "later"]);
  c.w.status = {};
  // Last review's work doesn't count.
  c.w.evidence = [star("old", { starredAt: "2025-06-01T00:00:00.000Z" })];
  assert.deepEqual(await c.states("evidence"), ["done", "now", "later", "later"]);
  c.w.evidence = [star("p1"), star("p2")];
  await c.call("link_evidence", { items: [{ id: "p1", goal_ids: ["a"] }, { id: "p2", goal_ids: [] }] });
  assert.deepEqual(await c.states("evidence"), ["done", "done", "done", "now"]);
  assert.equal(c.w.evidence[0]!.impact, "");
  const { body } = await c.call("link_evidence", { items: [{ id: "p1", impact: "Faster" }, { id: "p2", impact: "Safer" }, { id: "gone", impact: "x" }] });
  assert.deepEqual(body, { saved: 2, notStarred: ["gone"] });
  assert.deepEqual(c.w.evidence[0]!.goalIds, ["a"]);
  assert.deepEqual(await c.states("evidence"), ["done", "done", "done", "done"]);
  assert.match((await c.call("link_evidence", { items: [{ id: "p1", goal_ids: ["nope"] }] })).text, /Not one of your goals: nope/);
});

test("plan: draft from the goal's own gaps, save, tick off", async () => {
  const c = await connect({ specs: { a: COUNTER, b: PLAN } });
  const p = await c.open("plan");
  assert.deepEqual(p.plan!.candidates.map((x) => [x.goalId, x.targets.map((t) => t.tier)]), [
    ["a", ["achieved", "over_achieved", "role_model"]],
    ["b", ["achieved", "over_achieved", "role_model"]],
  ]);
  const draft = (await c.call("draft_completion_plan", { targets: [{ goal_id: "a", tier: "over_achieved" }, { goal_id: "b", tier: "achieved" }] })).body;
  assert.deepEqual(draft.goals[0].actions.map((x: { title: string; due: string }) => [x.title, x.due]), [
    ["Log 3 more sessions for Q1", "2027-06-16"],
    ["Reach: Two a month", "2027-06-16"],
    ["Star work that proves it", "2027-06-23"],
  ]);
  assert.equal(draft.goals[1].actions[0].title, "Fill in Dec 26 and Jan 27");
  assert.equal(draft.goals[1].actions[0].due, "2027-02-22");
  assert.deepEqual(await c.states("plan"), ["done", "now", "later"]);

  const [first] = draft.goals[0].actions;
  const saved = (await c.call("save_completion_plan", {
    goals: [{ goal_id: "a", tier: "over_achieved", actions: [{ id: first.id, title: "Three sessions", due: "2027-03-01" }, { title: "Ask for feedback" }] }],
  })).body;
  assert.equal(saved.goals[0].actions[0].id, first.id);
  assert.deepEqual(await c.states("plan"), ["done", "done", "now"]);
  await c.call("tick_plan_action", { action_id: first.id });
  assert.equal((await c.open("plan")).steps[2]!.note, "1 of 2 done");

  // Going back to add a goal keeps what is planned, and what is done.
  const again = (await c.call("draft_completion_plan", { targets: [{ goal_id: "a", tier: "over_achieved" }, { goal_id: "b", tier: "achieved" }] })).body;
  assert.deepEqual(again.goals[0].actions.map((x: { title: string; done: boolean }) => [x.title, x.done]), [["Three sessions", true], ["Ask for feedback", false]]);
  // Editing the text keeps it done.
  const kept = (await c.call("save_completion_plan", { goals: [{ goal_id: "a", tier: "over_achieved", actions: [{ id: first.id, title: "Edited" }] }] })).body;
  assert.equal(kept.goals[0].actions[0].done, true);
  assert.deepEqual(await c.states("plan"), ["done", "done", "done"]);

  assert.equal((await c.call("tick_plan_action", { action_id: "nope" })).isError, true);
  assert.equal((await c.call("save_completion_plan", { goals: [{ goal_id: "zz", tier: "achieved", actions: [{ title: "x" }] }] })).isError, true);
  // A replaced goal tree takes its plan with it.
  c.w.l1s = [];
  assert.equal((await c.open("plan")).plan!.status, "none");
});

test("a plan for a goal due tomorrow or long past never asks for a date before tomorrow", async () => {
  const c = await connect({ specs: { a: COUNTER } });
  c.w.l1s[0]!.l2s[0]!.dueDate = "2027-02-16";
  const soon = (await c.call("draft_completion_plan", { targets: [{ goal_id: "a", tier: "achieved" }] })).body;
  assert.ok(soon.goals[0].actions.every((x: { due: string }) => x.due === "2027-02-16"));
  c.w.guided = {};
  c.w.l1s[0]!.l2s[0]!.dueDate = "2026-06-30";
  const past = (await c.call("draft_completion_plan", { targets: [{ goal_id: "a", tier: "achieved" }] })).body;
  assert.ok(past.goals[0].actions.every((x: { due: string }) => x.due > "2027-02-15"));
});

const planned = (status: "draft" | "active" = "active"): GuidedView => ({
  plan: {
    status,
    goals: [
      { goalId: "a", tier: "achieved", actions: [{ id: "a1", title: "One", due: "2027-03-01", doneAt: NOW }, { id: "a2", title: "Two", due: null, doneAt: null }] },
      { goalId: "b", tier: "achieved", actions: [{ id: "b1", title: "Star work that proves it", due: "2027-04-01", doneAt: null }] },
    ],
  },
});
const shape = (body: { goals: Array<{ goalId: string; actions: Array<{ title: string; done: boolean }> }> }) =>
  body.goals.map((g) => [g.goalId, ...g.actions.map((x) => `${x.title}${x.done ? " (done)" : ""}`)]);

test("drafting one goal leaves the rest of the plan alone", async () => {
  const c = await connect({ specs: { a: COUNTER, b: COUNTER }, guided: planned() });
  const { body } = await c.call("draft_completion_plan", { targets: [{ goal_id: "b", tier: "over_achieved" }] });
  assert.deepEqual(shape(body)[0], ["a", "One (done)", "Two"]);
  assert.equal(body.goals[1].tier, "over_achieved");
  assert.equal(body.status, "draft");
});

test("drafting what is planned already changes nothing, and a goal leaves only when asked", async () => {
  const c = await connect({ specs: { a: COUNTER, b: COUNTER }, guided: planned() });
  const same = (await c.call("draft_completion_plan", { targets: [{ goal_id: "b", tier: "achieved" }] })).body;
  assert.equal(same.status, "active");
  assert.equal(same.goals.length, 2);
  const less = (await c.call("draft_completion_plan", { targets: [{ goal_id: "b", tier: "achieved" }], leave_out: ["a"] })).body;
  assert.deepEqual(shape(less), [["b", "Star work that proves it"]]);
});

test("one action comes out of a draft or a saved plan, and nothing else moves", async () => {
  for (const status of ["draft", "active"] as const) {
    const c = await connect({ guided: planned(status) });
    const { body } = await c.call("remove_from_plan", { action_ids: ["a2"] });
    assert.deepEqual(shape(body), [["a", "One (done)"], ["b", "Star work that proves it"]]);
    assert.equal(body.status, status);
    // The last action takes its goal along.
    assert.deepEqual(shape((await c.call("remove_from_plan", { action_ids: ["b1"] })).body), [["a", "One (done)"]]);
    assert.deepEqual(shape((await c.call("remove_from_plan", { goal_ids: ["a"] })).body), []);
    assert.equal((await c.open("plan")).plan!.status, "none");
  }
});

test("a wrong id removes nothing at all", async () => {
  const c = await connect({ guided: planned() });
  const out = await c.call("remove_from_plan", { action_ids: ["a2", "nope"] });
  assert.match(out.text, /Not in the plan: nope/);
  assert.equal(c.w.guided.plan!.goals[0]!.actions.length, 2);
  assert.equal((await c.call("remove_from_plan", {})).isError, true);
});

test("actions are added, reworded and moved one by one", async () => {
  const c = await connect({ guided: planned() });
  const { body } = await c.call("update_plan_actions", {
    add: [{ goal_id: "b", title: "Ask Sam for feedback", due: "2027-05-01" }],
    edit: [{ action_id: "a1", title: "One, done well" }, { action_id: "b1", due: null }],
  });
  assert.deepEqual(shape(body), [["a", "One, done well (done)", "Two"], ["b", "Star work that proves it", "Ask Sam for feedback"]]);
  assert.equal(body.goals[1].actions[0].due, null);
  assert.equal(body.goals[0].actions[0].due, "2027-03-01");
  assert.equal(body.status, "active");
  assert.match((await c.call("update_plan_actions", { edit: [{ action_id: "zz", title: "x" }] })).text, /Not in the plan/);
  assert.equal((await c.call("update_plan_actions", { edit: [{ action_id: "a1" }] })).isError, true);
  assert.equal((await c.call("update_plan_actions", { edit: [{ action_id: "a1", due: "2027-02-31" }] })).isError, true);
});

test("a goal new to the plan needs its tier, and there must be a plan", async () => {
  const c = await connect({ guided: planned() });
  await c.call("remove_from_plan", { goal_ids: ["b"] });
  assert.match((await c.call("update_plan_actions", { add: [{ goal_id: "b", title: "x" }] })).text, /isn't in the plan yet/);
  const added = (await c.call("update_plan_actions", { add: [{ goal_id: "b", title: "x", tier: "achieved" }] })).body;
  assert.deepEqual(shape(added)[1], ["b", "x"]);
  const none = await connect();
  assert.match((await none.call("update_plan_actions", { add: [{ goal_id: "b", title: "x", tier: "achieved" }] })).text, /no completion plan yet/);
});
