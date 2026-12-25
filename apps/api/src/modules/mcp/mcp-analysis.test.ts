/**
 * MCP server, phase 3: the pure analysis (gap to next tier, plan check,
 * progress report, cycle comparison, grader input) and the agent tools
 * through a real MCP client, with data and agents stubbed (no Mongo, no
 * model calls).
 */

import { compareGoals, compareText } from "./compare.js";
import assert from "node:assert/strict";
import test from "node:test";
import { ObjectId } from "mongodb";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { User } from "../../db/types.js";
import { AgentBudget, type McpAgents } from "./agents.js";
import { rubricLines } from "./analysis-tools.js";
import {
  checkGoalPlan,
  compareCycles,
  closestText, closestToNextTier, gapToNextTier,
  planDataSummary,
  progressReport,
  tierDataSummary,
  tierLadderFor,
} from "./analysis.js";
import type { GoalDetail, GoalHealth, GoalTreeView, McpData, SnapshotView } from "./data.js";
import { createMcpServer } from "./server.js";
import type { McpPrincipal } from "./tokens.js";

// ─── fixtures ────────────────────────────────────────────────────────

const l2 = (id: string, title: string, extra: Record<string, unknown> = {}) => ({
  id, code: id.toUpperCase(), title, description: "", rubric: "", weightage: 50, priority: "" as const,
  startDate: "", dueDate: "2027-03-01", category: "", ...extra,
});

const tree: GoalTreeView = {
  l1s: [
    { id: "o1", code: "O1", title: "Delivery", description: "", rubric: "", weightage: 60, category: "", l2s: [
      l2("g1", "Ship the API", { description: "Ship v2", rubric: "- Has tests\n- Has docs\n\n2) Reviewed" }),
      l2("g2", "Review turnaround", { weightage: 30, dueDate: "", startDate: "2027-01-01" }),
    ] },
    { id: "o2", code: "O2", title: "Growth", description: "", rubric: "", weightage: 30, category: "", l2s: [] },
  ],
  assigned: [],
  updatedAt: "2026-12-01T00:00:00.000Z",
};

const healthRow = (id: string, status: string, tier: string | null = null) => ({
  id, code: id.toUpperCase(), title: id, status, statusReason: null, tier: tier ? { tier, source: "ai", gradedAt: "2026-12-01" } : null,
});

const health = {
  summary: {},
  groups: [{ l1: { id: "o1", title: "Delivery" }, goals: [healthRow("g1", "on-pace", "achieved"), healthRow("g2", "unclassified")] }],
} as unknown as GoalHealth;

const tiers = [
  { key: "not_achieved", criterion: "Under 4 a week" },
  { key: "achieved", criterion: "4 a week" },
  { key: "over_achieved", criterion: "6 a week" },
  { key: "role_model", criterion: "8 a week and mentors others" },
];

function detail(over: Partial<GoalDetail> = {}): GoalDetail {
  return {
    goal: { id: "g1", code: "G1", title: "Ship the API", category: "" },
    l1: null,
    spec: { tiers, target: { op: ">=", value: 4, period: "week" }, cadence: "weekly", unit: "PRs" },
    ai: { tier: "achieved", reasoning: "ok", confidence: "high", gradedAt: "2026-12-10T00:00:00.000Z" },
    manager: null,
    entries: [{ ts: "2026-12-20T12:00:00.000Z", source: "manual", periodKey: "W51", note: "good week", cells: [{ label: "Value", kind: "number", value: "3", unit: "PRs", evidence: null, isLink: false }] }],
    evidence: [{ ts: "2026-12-20T12:00:00.000Z", from: null, text: "https://example.test/pr/1", kind: "link" }],
    entryCount: 5,
    windows: [{ key: "W51", label: "W51", total: 3, entries: 2, unit: "PRs" }],
    rubric: null,
    ...over,
  } as unknown as GoalDetail;
}

// ─── compare and rank ────────────────────────────────────────────────

const standing = (have: number, need: number, unit: string, over: object = {}) =>
  ({ have, need, op: ">=", unit, verdict: "behind", label: "Behind target", tone: "lemon", span: "cycle", text: `Behind target: ${have} of ${need} ${unit}.`, ...over });
const inHealth = (...goals: object[]) => ({
  timeline: { today: "2026-12-25" },
  objectives: [{ goals: goals.map((g, i) => ({ id: `g${i}`, title: `Goal ${i}`, status: "on-pace", statusLabel: "Up to date", dueDate: "2026-12-31", tier: null, counts: null, automatic: false, reading: null, target: null, ...g })) }],
}) as unknown as Parameters<typeof compareGoals>[1];

test("goals are only compared by number when they count the same thing over the same stretch", () => {
  const same = compareGoals(["g0", "g1"], inHealth({ target: standing(4, 6, "sessions") }, { target: standing(5, 12, "Sessions") }));
  assert.deepEqual([same.sameUnit, same.note], [true, null]);
  const differs = (over: object) => compareGoals(["g0", "g1"], inHealth({ target: standing(4, 6, "sessions") }, { target: over })).note;
  assert.match(differs(standing(90, 95, "%"))!, /can't be compared/);
  assert.match(differs(standing(4, 6, "sessions", { span: "quarter" }))!, /can't be compared/);
  assert.match(differs(standing(4, 6, "sessions", { op: "<=" }))!, /can't be compared/);
  assert.match(compareText(compareGoals(["g0", "g1"], inHealth({ target: standing(4, 6, "sessions"), counts: { logged: 3, missing: 1, total: 4 } }, {}))), /Goal 0: Behind target.*3 of 4 periods logged\. 6 days left\. Not graded yet[\s\S]*Goal 1: No number against a target/);
});

test("closest to the next tier ranks by the goal's own number, and keeps goals that only have a target", () => {
  const rank = closestToNextTier([
    { goal: { id: "a", title: "Far" }, hasLadder: true, currentTier: null, nextTier: { tier: "achieved", label: "Achieved", criterion: "12" }, pace: null, automatic: false, toNextTier: { share: 0.2, text: "2 of 12." } },
    { goal: { id: "b", title: "Words" }, hasLadder: true, currentTier: null, nextTier: { tier: "achieved", label: "Achieved", criterion: "Mentors others" }, pace: null, automatic: false, toNextTier: null },
    { goal: { id: "c", title: "Near" }, hasLadder: true, currentTier: null, nextTier: { tier: "achieved", label: "Achieved", criterion: "6" }, pace: null, automatic: false, toNextTier: { share: 0.9, text: "5 of 6." } },
    { goal: { id: "d", title: "Mentoring" }, hasLadder: false, currentTier: null, nextTier: null, pace: standing(5, 12, "sessions"), automatic: false },
  ] as unknown as Parameters<typeof closestToNextTier>[0]);
  assert.deepEqual(rank.goals.map((g) => g.title), ["Near", "Far", "Words"]);
  assert.match(closestText(rank), /Near[\s\S]*Far[\s\S]*not ranked[\s\S]*Words[\s\S]*A target but no tiers[\s\S]*Mentoring: Behind target: 5 of 12 sessions/);
});

// ─── gap to next tier ────────────────────────────────────────────────

test("gapToNextTier names the next rung and the numeric gap", () => {
  const g = gapToNextTier(detail()) as { nextTier: { tier: string }; numericGap: { remaining: number }; currentTier: { decidedBy: string } };
  assert.equal(g.currentTier.decidedBy, "ai");
  assert.equal(g.nextTier.tier, "over_achieved");
  assert.equal(g.numericGap.remaining, 1);
});

test("gapToNextTier prefers the manager grade, handles the top and a missing ladder", () => {
  const top = gapToNextTier(detail({ manager: { tier: "role_model", note: "", gradedByName: "M", gradedAt: "2026-12-11T00:00:00.000Z", ack: null } }));
  assert.equal(top.nextTier, null);
  assert.match(top.message, /top tier/);
  const none = gapToNextTier(detail({ spec: null }));
  assert.equal(none.hasLadder, false);
  const ungraded = gapToNextTier(detail({ ai: null })) as { nextTier: { tier: string } };
  assert.equal(ungraded.nextTier.tier, "achieved");
});

// ─── plan check ──────────────────────────────────────────────────────

test("checkGoalPlan flags weights, dates, empty objectives and missing trackers", () => {
  const out = checkGoalPlan({ tree, health, now: new Date("2026-12-21T00:00:00Z") });
  assert.equal(out.ok, false);
  const text = out.issues.map((i) => `${i.severity}:${i.goalId ?? "-"}:${i.issue}`);
  assert.ok(text.some((t) => t.startsWith("fix:-:Objective weights add up to 90")), text.join("\n"));
  assert.ok(text.some((t) => t.startsWith("fix:o1:Goal weights in this objective add up to 80")));
  assert.ok(text.some((t) => t.startsWith("check:o2:Objective has no goals")));
  assert.ok(text.some((t) => t.startsWith("check:g2:No due date")));
  assert.ok(text.some((t) => t.startsWith("fix:g2:No tracker yet")));
  assert.ok(text.some((t) => t.startsWith("tip:g2:")));
  assert.ok(!text.some((t) => t.includes("g1:No description")));
  assert.deepEqual(out.issues.map((i) => i.severity), [...out.issues.map((i) => i.severity)].sort((a, b) => ["fix", "check", "tip"].indexOf(a) - ["fix", "check", "tip"].indexOf(b)));
});

test("checkGoalPlan passes a clean plan and catches inverted and past dates", () => {
  const clean: GoalTreeView = { ...tree, l1s: [{ ...tree.l1s[0]!, weightage: 100, l2s: [l2("g1", "A", { description: "x", weightage: 100 })] }] };
  const calm = { ...health, groups: [{ ...health.groups[0]!, goals: [healthRow("g1", "on-pace")] }] } as unknown as GoalHealth;
  assert.equal(checkGoalPlan({ tree: clean, health: calm, now: new Date("2026-12-21T00:00:00Z") }).ok, true);
  const bad: GoalTreeView = { ...clean, l1s: [{ ...clean.l1s[0]!, l2s: [l2("g1", "A", { description: "x", weightage: 100, startDate: "2026-12-10", dueDate: "2026-12-01" })] }] };
  const out = checkGoalPlan({ tree: bad, health: calm, now: new Date("2026-12-21T00:00:00Z") });
  assert.deepEqual(out.issues.map((i) => i.issue), ["Start date is after the due date.", "Due date 2026-12-01 has passed."]);
});

test("checkGoalPlan asks for setup on a half-set-up tracker, not on a delegated goal", () => {
  const issues = (over: object) => {
    const rows = [{ ...healthRow("g1", "needs-setup"), ...over }];
    const h = { ...health, groups: [{ ...health.groups[0]!, goals: rows }] } as unknown as GoalHealth;
    return checkGoalPlan({ tree, health: h, now: new Date("2026-12-21T00:00:00Z") }).issues.filter((i) => i.kind === "tracker").map((i) => i.goalId);
  };
  assert.deepEqual(issues({}), ["g1"]);
  assert.deepEqual(issues({ readiness: "delegated" }), []);
});

test("checkGoalPlan accepts goal weights that add up to 100 across the whole plan", () => {
  const plan: GoalTreeView = { ...tree, l1s: [
    { ...tree.l1s[0]!, id: "o1", weightage: 60, l2s: [l2("g1", "A", { weightage: 60 })] },
    { ...tree.l1s[0]!, id: "o2", weightage: 40, l2s: [l2("g2", "B", { weightage: 40 })] },
  ] };
  const weights = (t: GoalTreeView) => checkGoalPlan({ tree: t, health, now: new Date("2026-12-21T00:00:00Z") }).issues.filter((i) => i.issue.includes("weights"));
  assert.deepEqual(weights(plan), []);
  plan.l1s[1]!.l2s[0]!.weightage = 30;
  assert.deepEqual(weights(plan).map((i) => i.goalId), ["o1", "o2"]);
});

// ─── progress report ─────────────────────────────────────────────────

const snap = (week: string, merged: number, g1: Record<string, unknown> | null, partial = false): SnapshotView => ({
  week, capturedAt: "2026-12-01T00:00:00.000Z", capturedBy: "auto", partial,
  metrics: { merged, reviews: 1, turnaround: 10, linkage: 0.5, rounds: 1 }, note: "",
  goalReadings: g1 ? { g1 } : {},
});

test("progressReport trends oldest to newest and counts pace per goal", () => {
  const out = progressReport({
    snapshots: [
      snap("W51-2026", 9, { weekContribution: 4, cumulative: 12, onPace: true }),
      snap("W50-2026", 5, { weekContribution: 2, cumulative: 8, onPace: false }, true),
      snap("W49-2026", 3, null),
    ],
    tree,
  }) as unknown as { from: string; to: string; headline: { merged: { change: number; series: Array<number | null> } }; goals: Array<{ title: string; weeksOnPace: number; weeksBehindPace: number; latest: { cumulative: number } }>; partialWeeks: string[] };
  assert.equal(out.from, "W49-2026");
  assert.equal(out.to, "W51-2026");
  // W50 is partial: frozen without the delivery metrics.
  assert.deepEqual(out.headline.merged.series, [3, null, 9]);
  assert.equal(out.headline.merged.change, 6);
  assert.deepEqual(out.partialWeeks, ["W50-2026"]);
  assert.equal(out.goals[0]!.title, "Ship the API");
  assert.equal(out.goals[0]!.weeksOnPace, 1);
  assert.equal(out.goals[0]!.weeksBehindPace, 1);
  assert.equal(out.goals[0]!.latest.cumulative, 12);
  assert.equal((progressReport({ snapshots: [], tree }) as { weeks: number }).weeks, 0);
});

// ─── cycle comparison ────────────────────────────────────────────────

test("compareCycles matches by code then title and reports tier changes", () => {
  const out = compareCycles({
    archive: {
      id: "c1", label: "2025", archivedAt: "2026-01-01T00:00:00.000Z",
      l1s: [{ id: "x", code: "", title: "Old", description: "", rubric: "", weightage: 100, category: "", l2s: [
        l2("old1", "Something else", { code: "G1" }),
        l2("old2", "review   TURNAROUND", { code: "" }),
        l2("old3", "Dropped goal", { code: "" }),
      ] }],
      report: {
        old1: { tier: "not_achieved", source: "ai", gradedAt: new Date(), note: null },
        old2: { tier: "achieved", source: "manager", gradedAt: new Date(), note: "x" },
      },
    },
    tree,
    health,
  });
  assert.deepEqual(out.carriedOver.map((m) => [m.title, m.change]), [["Ship the API", "up"], ["Review turnaround", "unknown"]]);
  assert.deepEqual(out.notCarriedOver, ["Dropped goal"]);
  assert.deepEqual(out.newThisCycle, []);
  assert.equal(out.then.tiers.ungraded, 1);
  assert.equal(out.now.tiers.achieved, 1);
});

// ─── grader input ────────────────────────────────────────────────────

test("tierLadderFor and tierDataSummary build the grader's input", () => {
  assert.deepEqual(tierLadderFor(detail()), {
    notAchieved: "Under 4 a week", achieved: "4 a week", overAchieved: "6 a week", roleModel: "8 a week and mentors others",
  });
  const text = tierDataSummary(detail());
  assert.match(text, /Target: >= 4 per week PRs/);
  assert.match(text, /- W51: 3 PRs \(2 entries\)/);
  assert.match(text, /2026-12-20 \[W51\]: Value: 3 PRs \(note: good week\)/);
  assert.ok(tierDataSummary(detail(), 40).length <= 40);
});

test("planDataSummary counts the plan's periods, not a replaced plan's entries", () => {
  const spec = {
    widget: "COMPOSED",
    fields: [{ id: "done", kind: "checkbox", label: "Done" }],
    composed: { cadence: "weekly", cycleStart: "2026-11-29", cycleEnd: "2026-12-12", periods: [{ key: "a", label: "Trial" }, { key: "b", label: "Sign-off" }] },
  };
  const row = (day: string, periodKey: string, done: boolean, note: string | null = null) => ({
    id: day, ts: Date.parse(`${day}T12:00:00Z`), value: { periodKey, values: { done } }, note, source: "mcp",
  });
  // Newest first: the two rows for week 1 share a time, and the newer one wins.
  const text = planDataSummary(
    spec,
    [row("2026-12-02", "2026-W1", true, "ran it"), row("2026-12-02", "2026-W1", false), row("2026-11-30", "2026-11", true, "old note")],
    Date.parse("2026-12-21T12:00:00Z"),
  );
  assert.match(text, /1 of 2 weekly periods complete/);
  assert.match(text, /Not complete: 2026-W2 Sign-off\./);
  assert.match(text, /ran it/);
  assert.doesNotMatch(text, /old note/);
  assert.match(planDataSummary(spec, [], 0), /Nothing logged yet/);
});

test("rubricLines strips bullets and blank lines", () => {
  assert.deepEqual(rubricLines("- Has tests\n* Has docs\n\n2) Reviewed\n"), ["Has tests", "Has docs", "Reviewed"]);
  assert.deepEqual(rubricLines(null), []);
});

test("AgentBudget refuses past the hourly limit and frees up after the window", () => {
  const b = new AgentBudget(3, 1000);
  b.spend("t", 2, 0);
  assert.throws(() => b.spend("t", 2, 10), /limited to 3 calls an hour/);
  b.spend("t", 1, 20);
  b.spend("other", 3, 20);
  b.spend("t", 3, 2000);
});

// ─── agent tools through a real MCP client ──────────────────────────

const principal: McpPrincipal = {
  userId: new ObjectId(),
  orgId: new ObjectId(),
  user: { status: "active", role: "dev", roles: ["dev"] } as unknown as User,
  tokenId: new ObjectId(),
  scopes: ["goals:read"],
};

const data = {
  async goalTree() { return tree; },
  async goalHealth() { return health; },
  async goalDetail(_p: unknown, id: string) { return id === "g1" ? detail({ rubric: "- Has tests\n- Has docs" }) : detail({ goal: { id, code: "", title: id, category: "" }, spec: null }); },
  async goalSpec() { return null; },
  async listSnapshots() { return []; },
  async pastCycle() { return null; },
} as unknown as McpData;

function stubAgents() {
  const calls: Array<{ fn: string; arg: unknown }> = [];
  const agents: McpAgents = {
    async classify(goals) {
      calls.push({ fn: "classify", arg: goals });
      return goals.map((g) =>
        g.id === "g2"
          ? { goalId: g.id, spec: { widget: "MANUAL", manual: { kind: "COUNTER", cadence: "weekly", unit: "reviews" }, reasoning: "Count reviews." } }
          : { goalId: g.id, error: "boom" },
      );
    },
    async compose(_owner, input) {
      calls.push({ fn: "compose", arg: input });
      return { spec: {}, seeded: false, unrepresented: [] };
    },
    async readDocument({ bytes, filename }) {
      calls.push({ fn: "readDocument", arg: { bytes: bytes.toString(), filename } });
      return { text: "Jan: learn Rust.", truncated: false, warnings: [] };
    },
    async gradeTier(input) {
      calls.push({ fn: "gradeTier", arg: input });
      return { verdict: { tier: "over_achieved", reasoning: "Six a week.", confidence: "medium" }, model: "stub" };
    },
    async gradePr(pr, rubric) {
      calls.push({ fn: "gradePr", arg: { pr, rubric } });
      return { verdict: { pass: false, reasoning: "No docs.", violations: ["Has docs"] }, model: "stub" };
    },
  };
  return { agents, calls };
}

async function connect(agents?: McpAgents, budget?: AgentBudget) {
  const server = createMcpServer(principal, data, { clientName: "test", ip: null, ua: null }, {
    now: () => new Date("2026-12-21T10:00:00Z"),
    audit: async () => {},
    ...(agents ? { agents } : {}),
    ...(budget ? { agentBudget: budget } : {}),
  });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "1" });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  return { client, close: () => Promise.all([client.close(), server.close()]) };
}

const parse = (r: unknown) => JSON.parse((r as { content: Array<{ text: string }> }).content[0]!.text);

test("agent tools appear only when agents are wired, marked read-only", async () => {
  const bare = await connect();
  const names = (await bare.client.listTools()).tools.map((t) => t.name);
  for (const n of ["analyze_goals", "grade_goal_tier", "grade_pr"]) assert.ok(!names.includes(n), n);
  await bare.close();

  const { agents } = stubAgents();
  const wired = await connect(agents);
  const tools = (await wired.client.listTools()).tools;
  for (const n of ["analyze_goals", "grade_goal_tier", "grade_pr"]) {
    const t = tools.find((x) => x.name === n);
    assert.ok(t, n);
    assert.equal(t.annotations?.readOnlyHint, true, n);
  }
  await wired.close();
});

test("analyze_goals defaults to goals without a tracker and saves nothing", async () => {
  const { agents, calls } = stubAgents();
  const { client, close } = await connect(agents);
  const out = parse(await client.callTool({ name: "analyze_goals", arguments: {} }));
  assert.deepEqual((calls[0]!.arg as Array<{ id: string; parentL1Title: string; kind: string }>).map((g) => [g.id, g.parentL1Title, g.kind]), [["g2", "Delivery", "L2"]]);
  assert.equal(out.saved, false);
  assert.equal(out.suggestions[0].goalId, "g2");
  assert.equal(out.suggestions[0].tracker.cadence, "weekly");

  const both = parse(await client.callTool({ name: "analyze_goals", arguments: { goal_ids: ["g1", "g2"] } }));
  assert.deepEqual(both.failed.map((f: { goalId: string }) => f.goalId), ["g1"]);
  assert.equal((calls[1]!.arg as Array<{ description?: string }>)[0]!.description, "Ship v2\n\n- Has tests\n- Has docs\n\n2) Reviewed");

  const unknown = (await client.callTool({ name: "analyze_goals", arguments: { goal_ids: ["nope"] } })) as { isError?: boolean; content: Array<{ text: string }> };
  assert.equal(unknown.isError, true);
  assert.match(unknown.content[0]!.text, /Not one of your own goals: nope/);
  await close();
});

test("grade_goal_tier sends the ladder and data summary and returns a preview", async () => {
  const { agents, calls } = stubAgents();
  const { client, close } = await connect(agents);
  const out = parse(await client.callTool({ name: "grade_goal_tier", arguments: { goal_id: "g1" } }));
  assert.equal(out.preview.tier, "over_achieved");
  assert.equal(out.saved, false);
  assert.equal(out.storedAiGrade.tier, "achieved");
  const arg = calls[0]!.arg as { tiers: { achieved: string }; currentData: string };
  assert.equal(arg.tiers.achieved, "4 a week");
  assert.match(arg.currentData, /W51/);

  const noLadder = (await client.callTool({ name: "grade_goal_tier", arguments: { goal_id: "g9" } })) as { isError?: boolean; content: Array<{ text: string }> };
  assert.equal(noLadder.isError, true);
  assert.match(noLadder.content[0]!.text, /no tier criteria/);
  assert.equal(calls.length, 1);
  await close();
});

test("grade_pr uses a given rubric or the goal's rubric, and needs one", async () => {
  const { agents, calls } = stubAgents();
  const { client, close } = await connect(agents);
  const out = parse(await client.callTool({ name: "grade_pr", arguments: { title: "Add API", body: "x", goal_id: "g1" } }));
  assert.equal(out.pass, false);
  assert.deepEqual(out.rubric, ["Has tests", "Has docs"]);
  parse(await client.callTool({ name: "grade_pr", arguments: { title: "Add API", rubric: ["Small"], ref: "!7" } }));
  assert.deepEqual(calls[1]!.arg, { pr: { id: "!7", title: "Add API", body: "", comments: [] }, rubric: ["Small"] });
  const none = (await client.callTool({ name: "grade_pr", arguments: { title: "Add API" } })) as { isError?: boolean };
  assert.equal(none.isError, true);
  assert.equal(calls.length, 2);
  await close();
});

test("agent calls stop at the token's hourly budget", async () => {
  const { agents, calls } = stubAgents();
  const { client, close } = await connect(agents, new AgentBudget(1, 60_000));
  parse(await client.callTool({ name: "grade_goal_tier", arguments: { goal_id: "g1" } }));
  const second = (await client.callTool({ name: "grade_goal_tier", arguments: { goal_id: "g1" } })) as { isError?: boolean; content: Array<{ text: string }> };
  assert.equal(second.isError, true);
  assert.match(second.content[0]!.text, /limited to 1 calls an hour/);
  assert.equal(calls.length, 1);
  await close();
});

test("compare_cycles says when there is nothing archived", async () => {
  const { client, close } = await connect();
  const res = (await client.callTool({ name: "compare_cycles", arguments: {} })) as { isError?: boolean; content: Array<{ text: string }> };
  assert.equal(res.isError, true);
  assert.match(res.content[0]!.text, /no archived cycles/);
  await close();
});

test("the planning prompts take their arguments", async () => {
  const { client, close } = await connect();
  const p = await client.getPrompt({ name: "plan_to_clear_goal", arguments: { goal_id: "g1" } });
  assert.match((p.messages[0]!.content as { text: string }).text, /goal g1/);
  const r = await client.getPrompt({ name: "prepare_my_review" });
  assert.match((r.messages[0]!.content as { text: string }).text, /compare_cycles/);
  await close();
});
