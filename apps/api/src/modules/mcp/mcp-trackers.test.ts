/**
 * Tracker setup over MCP: preview_tracker (analyst, composer, check) and
 * save_tracker, through a real MCP client with the agents and the write
 * layer stubbed in memory.
 */

import assert from "node:assert/strict";
import test from "node:test";
import { ObjectId } from "mongodb";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { GoalL1, User } from "../../db/types.js";
import { AgentBudget, type McpAgents } from "./agents.js";
import type { GoalTreeView, McpData } from "./data.js";
import { createMcpServer } from "./server.js";
import { isDevelopmentPlan } from "./plan-goal.js";
import type { McpPrincipal } from "./tokens.js";
import { checkTrackerSpec, trackerPreview } from "./trackers.js";
import type { McpWrites, SavedTracker } from "./writes.js";

const tree: GoalL1[] = [
  {
    id: "o1", code: "", title: "Growth", description: "", rubric: "", weightage: 100, category: "eng",
    l2s: [
      { id: "g1", code: "", title: "Give talks", description: "Share knowledge", rubric: "", weightage: 50, priority: "", startDate: "", dueDate: "", category: "eng" },
      { id: "g2", code: "", title: "PDP", description: "", rubric: "", weightage: 50, priority: "", startDate: "", dueDate: "", category: "eng" },
    ],
  },
];

const COUNTER = {
  title: "Give talks",
  kind: "manual",
  widget: "COUNTER",
  reasoning: "Count talks.",
  manual: { prompt: "Talks given", unit: "talks", cadence: "monthly", target: { op: ">=", value: 4, period: "month" } },
  tiers: { notAchieved: "Under 2", achieved: "4 talks", overAchieved: "6 talks", roleModel: "8 talks" },
};

const COMPOSED = {
  goalId: "g2",
  title: "PDP",
  kind: "manual",
  widget: "COMPOSED",
  reasoning: "User-described custom tracker (compose-widget).",
  composed: {
    cadence: "monthly",
    prompt: "Log the month",
    cycleStart: "2027-01-01",
    cycleEnd: "2027-06-30",
    periods: [{ key: "m1", label: "January", dueAt: "2027-01-31" }, { key: "m2", label: "February" }],
  },
  fields: [{ id: "done", kind: "checkbox", label: "Done" }],
  context: { required: true, questions: [{ id: "repo", prompt: "Which repo?", kind: "text" }] },
};

// ─── pure helpers ────────────────────────────────────────────────────

test("checkTrackerSpec validates, pins the goal and drops server-owned fields", () => {
  const ok = checkTrackerSpec("g1", { ...COUNTER, approval: { status: "approved" }, tiersLocked: true });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.spec.goalId, "g1");
    assert.equal(ok.spec.approval, undefined);
    assert.equal(ok.spec.tiersLocked, undefined);
  }
  const other = checkTrackerSpec("g1", { ...COUNTER, goalId: "g9" });
  assert.equal(other.ok, false);
  const bad = checkTrackerSpec("g1", { widget: "COUNTER" });
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.ok(bad.errors.some((e) => /title/.test(e)));
  assert.equal(checkTrackerSpec("g1", "nope").ok, false);
});

test("trackerPreview reads a counter and a build-your-own plan", () => {
  const c = checkTrackerSpec("g1", COUNTER);
  assert.ok(c.ok);
  const p = trackerPreview(c.ok ? c.spec : {});
  assert.equal(p.widget, "COUNTER");
  assert.equal(p.cadence, "monthly");
  assert.equal(p.unit, "talks");
  assert.deepEqual(p.target, { op: ">=", value: 4, period: "month" });
  assert.equal(p.tiers?.find((t) => t.tier === "achieved")?.criterion, "4 talks");
  assert.equal(p.needsApproval, false);
  assert.equal(p.plan, null);

  const b = trackerPreview(COMPOSED);
  assert.equal(b.needsApproval, true);
  assert.equal(b.plan?.periodCount, 2);
  assert.equal(b.plan?.cycleEnd, "2027-06-30");
  assert.deepEqual(b.plan?.periods[0], { key: "m1", label: "January", dueAt: "2027-01-31" });
  assert.deepEqual(b.contextQuestions.map((q) => q.id), ["repo"]);
  assert.deepEqual(b.fields?.map((f) => f.id), ["done"]);
});

// ─── tools through a real client ────────────────────────────────────

function setup(scopes: McpPrincipal["scopes"], opts: { engagement?: string; budget?: AgentBudget; save?: Partial<SavedTracker> } = {}) {
  const principal: McpPrincipal = {
    userId: new ObjectId(),
    orgId: new ObjectId(),
    user: { status: "active", role: "dev", roles: ["dev"], ...(opts.engagement ? { engagement: opts.engagement } : {}) } as unknown as User,
    tokenId: new ObjectId(),
    scopes,
  };
  const stored: Record<string, Record<string, unknown>> = { g1: { widget: "SCALE" } };
  const calls: Array<{ fn: string; arg: unknown }> = [];
  const view = (): GoalTreeView => ({ l1s: tree, assigned: [], updatedAt: null });
  const data = {
    goalTree: async () => view(),
    goalSpec: async (_p: McpPrincipal, id: string) => stored[id] ?? null,
    countUnreadNotifications: async () => 0,
  } as unknown as McpData;
  const agents: McpAgents = {
    async classify(goals) {
      calls.push({ fn: "classify", arg: goals });
      return goals.map((g) => (g.id === "g1" ? { goalId: g.id, spec: { ...COUNTER, goalId: g.id } } : { goalId: g.id, error: "boom" }));
    },
    async compose(owner, input) {
      calls.push({ fn: "compose", arg: { owner, input } });
      return { spec: { ...COMPOSED, goalId: input.goalId }, seeded: false, unrepresented: ["Quarterly 360 feedback"] };
    },
    async readDocument({ bytes, filename }) {
      calls.push({ fn: "readDocument", arg: { bytes: bytes.toString(), filename } });
      return { text: "Jan: learn Rust.", truncated: false, warnings: [] };
    },
    async gradeTier() { throw new Error("unused"); },
    async gradePr() { throw new Error("unused"); },
  };
  const noop = async () => { throw new Error("unused"); };
  const writes: McpWrites = {
    editTree: noop,
    appendReading: noop,
    upsertEvidence: noop,
    putContext: noop,
    replaceTree: noop,
    removeTracker: noop,
    async saveTracker(_p, goalId, spec) {
      calls.push({ fn: "saveTracker", arg: { goalId, spec } });
      const pending = spec.widget === "COMPOSED";
      return {
        spec,
        replaced: Boolean(stored[goalId]),
        approval: pending ? { status: "pending", submittedAt: 1 } : null,
        sentTo: pending ? { scope: "manager", name: "Mona" } : null,
        ...opts.save,
      };
    },
  };
  const server = createMcpServer(principal, data, { clientName: null, ip: null, ua: null }, {
    audit: async () => {},
    writes,
    agents,
    agentBudget: opts.budget ?? new AgentBudget(),
  });
  return { server, calls };
}

async function connect(scopes: McpPrincipal["scopes"], opts: Parameters<typeof setup>[1] = {}) {
  const s = setup(scopes, opts);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "t", version: "1" });
  await Promise.all([s.server.connect(b), client.connect(a)]);
  const call = async (name: string, args: Record<string, unknown>) => {
    const r = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: Array<{ text: string }> };
    return { isError: Boolean(r.isError), body: r.isError ? r.content[0]!.text : JSON.parse(r.content[0]!.text) };
  };
  return { ...s, client, call, close: () => Promise.all([client.close(), s.server.close()]) };
}

test("preview_tracker is there for every token; save_tracker only for write tokens", async () => {
  const ro = await connect(["goals:read"]);
  const roNames = (await ro.client.listTools()).tools.map((t) => t.name);
  assert.ok(roNames.includes("preview_tracker"));
  assert.ok(!roNames.includes("save_tracker"));
  const prompts = (await ro.client.listPrompts()).prompts.map((p) => p.name);
  assert.ok(prompts.includes("set_up_my_trackers"));
  await ro.close();

  const rw = await connect(["goals:read", "goals:write"]);
  const tools = (await rw.client.listTools()).tools;
  assert.equal(tools.find((t) => t.name === "save_tracker")?.annotations?.readOnlyHint, false);
  await rw.close();
});

test("preview_tracker analyze runs the analyst and saves nothing", async () => {
  const c = await connect(["goals:read", "goals:write"]);
  const out = await c.call("preview_tracker", { goal_id: "g1", mode: "analyze" });
  assert.equal(out.isError, false);
  assert.equal(out.body.saved, false);
  assert.equal(out.body.preview.widget, "COUNTER");
  assert.equal(out.body.spec.goalId, "g1");
  assert.deepEqual(out.body.replaces, { kind: out.body.replaces.kind, widget: "SCALE" });
  const sent = c.calls[0]!.arg as Array<{ id: string; description?: string; parentL1Title?: string }>;
  assert.equal(sent[0]!.description, "Share knowledge");
  assert.equal(sent[0]!.parentL1Title, "Growth");
  assert.deepEqual(c.calls.map((x) => x.fn), ["classify"]);

  const failed = await c.call("preview_tracker", { goal_id: "g2", mode: "analyze", not_my_plan: true });
  assert.match(failed.body, /boom/);
  await c.close();
});

test("preview_tracker describe runs the composer with the document text", async () => {
  const c = await connect(["goals:read"]);
  const out = await c.call("preview_tracker", { goal_id: "g2", mode: "describe", document_text: "Jan: learn Rust. Feb: ship a crate." });
  assert.equal(out.isError, false);
  assert.equal(out.body.preview.needsApproval, true);
  assert.equal(out.body.preview.plan.periodCount, 2);
  assert.deepEqual(out.body.notCovered, ["Quarterly 360 feedback"]);
  assert.equal(out.body.replaces, null);
  const { input } = c.calls[0]!.arg as { input: { goalTitle: string; description: string; documentText?: string } };
  assert.equal(input.goalTitle, "PDP");
  assert.match(input.description, /PDP/);
  assert.match(input.documentText ?? "", /Rust/);

  const none = await c.call("preview_tracker", { goal_id: "g1", mode: "describe" });
  assert.match(none.body, /needs a description/);
  await c.close();
});

test("a development plan goal needs its document before any AI call", async () => {
  const c = await connect(["goals:read"]);
  for (const args of [{ mode: "analyze" }, { mode: "describe", description: "Track my plan" }, { mode: "describe", document_text: "  " }]) {
    const out = await c.call("preview_tracker", { goal_id: "g2", ...args });
    assert.match(out.body, /attach it/);
  }
  assert.equal(c.calls.length, 0);
  await c.close();
});

test("isDevelopmentPlan finds a person's own plan, not a team's", () => {
  for (const t of [
    "PDP",
    "Complete 100% of Personalized Development Plan Milestones as Defined by Chapter Lead",
    "Finish my personal development plan",
    "Individual Development Plan 2027",
    "Personalised Professional Development Plans",
  ]) assert.equal(isDevelopmentPlan(t), true, t);
  for (const t of ["85% of staff complete their Professional Development Plans", "Every team member has a PDP", "Software development plan", "Give talks"]) {
    assert.equal(isDevelopmentPlan(t), false, t);
  }
});

test("read_plan_document returns the file's text and is hidden from the assistant", async () => {
  const c = await connect(["goals:read"]);
  const tool = (await c.client.listTools()).tools.find((t) => t.name === "read_plan_document");
  assert.deepEqual((tool?._meta?.ui as { visibility: string[] }).visibility, ["app"]);
  const out = await c.call("read_plan_document", { filename: "plan.csv", content_base64: Buffer.from("a,b").toString("base64") });
  assert.deepEqual(out.body, { filename: "plan.csv", text: "Jan: learn Rust.", truncated: false, warnings: [] });
  assert.deepEqual(c.calls[0], { fn: "readDocument", arg: { bytes: "a,b", filename: "plan.csv" } });
  await c.close();
});

test("someone who may not send documents describes the tracker instead", async () => {
  const c = await connect(["goals:read"], { engagement: "crealogix" });
  assert.equal((await c.call("preview_tracker", { goal_id: "g2", mode: "describe", description: "Track my plan" })).isError, false);
  assert.match((await c.call("read_plan_document", { filename: "plan.csv", content_base64: "YQ==" })).body, /isn't available/);
  await c.close();
});

test("preview_tracker check validates an edited spec without an AI call", async () => {
  const c = await connect(["goals:read"]);
  const ok = await c.call("preview_tracker", { goal_id: "g1", mode: "check", spec: { ...COUNTER, manual: { ...COUNTER.manual, target: { op: ">=", value: 6, period: "month" } } } });
  assert.equal(ok.body.valid, true);
  assert.equal(ok.body.preview.target.value, 6);
  const bad = await c.call("preview_tracker", { goal_id: "g1", mode: "check", spec: { widget: "COUNTER" } });
  assert.equal(bad.body.valid, false);
  assert.ok(bad.body.errors.length > 0);
  assert.equal(c.calls.length, 0);
  await c.close();
});

test("preview_tracker refuses shared goals, objectives and unknown ids", async () => {
  const c = await connect(["goals:read"]);
  assert.match((await c.call("preview_tracker", { goal_id: "asg_x", mode: "analyze" })).body, /shared with you/);
  assert.match((await c.call("preview_tracker", { goal_id: "o1", mode: "analyze" })).body, /objective/);
  assert.match((await c.call("preview_tracker", { goal_id: "nope", mode: "analyze" })).body, /No goal/);
  assert.equal(c.calls.length, 0);
  await c.close();
});

test("AI previews spend the per-token budget; checks don't", async () => {
  const c = await connect(["goals:read"], { budget: new AgentBudget(1) });
  assert.equal((await c.call("preview_tracker", { goal_id: "g1", mode: "analyze" })).isError, false);
  assert.equal((await c.call("preview_tracker", { goal_id: "g1", mode: "check", spec: COUNTER })).isError, false);
  assert.match((await c.call("preview_tracker", { goal_id: "g1", mode: "analyze" })).body, /limited/);
  await c.close();
});

test("save_tracker validates and saves; a build-your-own tracker reports who approves it", async () => {
  const c = await connect(["goals:read", "goals:write"]);
  const counter = await c.call("save_tracker", { goal_id: "g1", spec: { ...COUNTER, approval: { status: "approved" } } });
  assert.equal(counter.isError, false);
  assert.equal(counter.body.replaced, true);
  assert.equal(counter.body.approval, null);
  assert.match(counter.body.next, /live/);
  const saved = c.calls.find((x) => x.fn === "saveTracker")!.arg as { spec: Record<string, unknown> };
  assert.equal(saved.spec.approval, undefined, "a caller can't approve its own tracker");

  const byo = await c.call("save_tracker", { goal_id: "g2", spec: COMPOSED });
  assert.equal(byo.body.approval, "pending");
  assert.deepEqual(byo.body.sentTo, { scope: "manager", name: "Mona" });
  assert.match(byo.body.next, /answer_goal_context/);
  assert.match(byo.body.next, /Mona/);

  const bad = await c.call("save_tracker", { goal_id: "g1", spec: { widget: "COUNTER" } });
  assert.match(bad.body, /didn't pass validation/);
  const shared = await c.call("save_tracker", { goal_id: "asg_1", spec: COUNTER });
  assert.match(shared.body, /shared with you/);
  assert.equal(c.calls.filter((x) => x.fn === "saveTracker").length, 2);
  await c.close();
});

test("save_tracker says when the org's admins approve", async () => {
  const c = await connect(["goals:read", "goals:write"], { save: { sentTo: { scope: "admins", name: null } } });
  const out = await c.call("save_tracker", { goal_id: "g2", spec: COMPOSED });
  assert.match(out.body.next, /admin/);
  await c.close();
});
