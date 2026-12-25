/**
 * MCP server, phase 1: token helpers, the pure result shaping, and every
 * tool exercised through a real MCP client over an in-memory transport
 * against stubbed data (no Mongo).
 */

import assert from "node:assert/strict";
import test from "node:test";
import { ObjectId } from "mongodb";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { User } from "../../db/types.js";
import { HttpError } from "../../middleware/error-handler.js";
import type { GoalHealth, GoalTreeView, McpData } from "./data.js";
import { createMcpServer } from "./server.js";
import {
  MCP_TOKEN_PREFIX,
  generateMcpToken,
  hashMcpToken,
  isTokenUsable,
  isUserAllowed,
  parseBearerToken,
  type McpPrincipal,
} from "./tokens.js";
import type { GoalPeriod, PeriodState } from "../manager/goal-health.js";
import { goalDetailView, goalHealthView, goalListView, whatsNext } from "./views.js";

// ─── tokens ──────────────────────────────────────────────────────────

test("generated tokens carry the prefix, hash stably, and keep a short display prefix", () => {
  const t = generateMcpToken();
  assert.ok(t.plaintext.startsWith(MCP_TOKEN_PREFIX));
  assert.equal(t.hash, hashMcpToken(t.plaintext));
  assert.ok(t.plaintext.startsWith(t.prefix));
  assert.ok(t.prefix.length < t.plaintext.length - 32);
  assert.notEqual(generateMcpToken().plaintext, t.plaintext);
});

test("parseBearerToken accepts only Bearer esh_mcp_ tokens", () => {
  const { plaintext } = generateMcpToken();
  assert.equal(parseBearerToken(`Bearer ${plaintext}`), plaintext);
  assert.equal(parseBearerToken(`bearer   ${plaintext}  `), plaintext);
  assert.equal(parseBearerToken(plaintext), null);
  assert.equal(parseBearerToken("Bearer some-companion-token-0123456789abcdef0123456789"), null);
  assert.equal(parseBearerToken(`Bearer ${MCP_TOKEN_PREFIX}short`), null);
  assert.equal(parseBearerToken(undefined), null);
  assert.equal(parseBearerToken(["Bearer x"]), null);
});

test("revoked or expired tokens and inactive users are refused", () => {
  const now = new Date("2026-12-21T12:00:00Z");
  assert.equal(isTokenUsable({ revokedAt: null, expiresAt: null }, now), true);
  assert.equal(isTokenUsable({ revokedAt: null, expiresAt: new Date("2026-12-22") }, now), true);
  assert.equal(isTokenUsable({ revokedAt: null, expiresAt: new Date("2026-12-20") }, now), false);
  assert.equal(isTokenUsable({ revokedAt: new Date("2026-12-01"), expiresAt: null }, now), false);
  assert.equal(isUserAllowed({ status: "active" }), true);
  for (const status of ["disabled", "invited", "pending_email", "pending_admin"] as const) {
    assert.equal(isUserAllowed({ status }), false, status);
  }
});

// ─── fixtures ────────────────────────────────────────────────────────

const tree: GoalTreeView = {
  l1s: [
    {
      id: "o1",
      code: "O1",
      title: "Delivery",
      description: "",
      rubric: "",
      weightage: 60,
      category: "",
      l2s: [
        { id: "g1", code: "G1", title: "Ship the API", description: "", rubric: "", weightage: 50, priority: "high", startDate: "", dueDate: "2026-12-25", category: "" },
        { id: "g2", code: "G2", title: "Review turnaround", description: "", rubric: "", weightage: 50, priority: "", startDate: "", dueDate: "2027-06-30", category: "" },
        { id: "g3", code: "G3", title: "Docs", description: "", rubric: "", weightage: 0, priority: "", startDate: "", dueDate: "2026-12-19", category: "" },
      ],
    },
  ],
  assigned: [],
  updatedAt: "2026-12-01T00:00:00.000Z",
};

function row(id: string, title: string, status: string, statusReason: string | null) {
  return {
    id, code: id.toUpperCase(), title, category: "", status, statusLabel: status, statusTone: "neutral",
    statusReason, logged: null, cadence: "weekly", readiness: "ready", kindLabel: null, variant: "manual",
    delegatedJudge: null, entryCount: 3, lastActivityAt: null, reading: null, readingAsOf: null, tier: null, aiTier: null, periods: null, source: null,
  };
}

const health = {
  user: { id: "u", displayName: "Dev", email: "d@x", role: "dev", department: null, level: null },
  summary: {
    total: 3, graded: 0, needsSetup: 0, noTracker: 0, delegatedToYou: 0, noData: 1, auto: 0, tracking: 0,
    byStatus: { "on-pace": 1, "not-logged": 1, behind: 1 }, worst: null, lastEntryAt: null, openDisputes: 0,
    byTier: { not_achieved: 0, achieved: 0, over_achieved: 0, role_model: 0 }, packet: null,
  },
  groups: [
    {
      l1: { id: "o1", code: "O1", title: "Delivery", category: "", weightage: 60 },
      goals: [
        row("g1", "Ship the API", "on-pace", null),
        row("g2", "Review turnaround", "not-logged", "Nothing logged for 2 weeks"),
        { ...row("g3", "Docs", "behind", "1 of 4 weeks"), logged: { done: 1, due: 4, owed: 3 } },
      ],
    },
  ],
} as unknown as GoalHealth;

// ─── views ───────────────────────────────────────────────────────────

test("goalListView flattens the tree and counts goals", () => {
  const v = goalListView(tree, true, health);
  assert.equal(v.totals.objectives, 1);
  assert.equal(v.totals.goals, 3);
  assert.deepEqual(v.objectives[0]!.goals.map((g) => g.id), ["g1", "g2", "g3"]);
});

const delegated = (id: string, title: string) => ({ ...row(id, title, "needs-setup", null), readiness: "delegated" });
const withGoals = (goals: unknown[], byStatus = {}) =>
  ({ ...health, summary: { ...health.summary, byStatus }, groups: [{ ...health.groups[0]!, goals }] }) as unknown as GoalHealth;

test("goalHealthView gives a delegated goal its own status, apart from the ones that need setup", () => {
  const view = (h: GoalHealth) => goalHealthView(h, tree, [], NOW);
  const v = view(withGoals([delegated("g1", "Restore"), row("g2", "Docs", "needs-setup", null)], { "needs-setup": 2 }));
  assert.deepEqual(v.objectives[0]!.goals.map((g) => [g.status, g.statusLabel]), [["delegated", "Delegated"], ["needs-setup", "needs-setup"]]);
  assert.deepEqual(v.summary.byStatus, { "needs-setup": 1, delegated: 1 });
  assert.deepEqual(view(withGoals([delegated("g1", "Restore")], { "needs-setup": 1 })).summary.byStatus, { delegated: 1 });
});

test("whatsNext leaves out a delegated goal, even when it is due", () => {
  const out = whatsNext({ health: withGoals([delegated("g1", "Ship the API"), row("g3", "Docs", "needs-setup", null)]), tree, unreadNotifications: 0, now: new Date("2026-12-21T10:00:00Z"), limit: 10 });
  assert.deepEqual(out.actions.map((a) => [a.kind, a.goalId]), [["status", "g3"]]);
});

test("whatsNext puts worst status first, then due dates, then notifications, without repeats", () => {
  const out = whatsNext({ health, tree, unreadNotifications: 2, now: new Date("2026-12-21T10:00:00Z"), limit: 10 });
  assert.deepEqual(
    out.actions.map((a) => [a.kind, a.goalId]),
    [["status", "g3"], ["status", "g2"], ["notifications", null]],
    "g1 is up to date, so there is nothing to do on it however soon it ends",
  );
  assert.equal(out.actions[2]!.message, "2 unread notifications.");
  assert.equal(out.more, 0);
});

test("whatsNext respects the limit and reports the rest", () => {
  const out = whatsNext({ health, tree, unreadNotifications: 0, now: new Date("2026-12-21T10:00:00Z"), limit: 1 });
  assert.equal(out.actions.length, 1);
  assert.equal(out.more, 1);
});

test("whatsNext reports overdue goals that are not already flagged", () => {
  const calm = { ...health, groups: [{ ...health.groups[0]!, goals: [{ ...row("g1", "Ship the API", "on-pace", null), entryCount: 0 }] }] } as unknown as GoalHealth;
  const out = whatsNext({ health: calm, tree, unreadNotifications: 0, now: new Date("2026-12-21T10:00:00Z"), limit: 10 });
  assert.deepEqual(out.actions.map((a) => [a.goalId, a.message]), [["g3", "Overdue by 2 days."], ["g1", "Due in 4 days."]]);
});

test("whatsNext lists an automatic goal only when it is behind, and says there is nothing to log", () => {
  const goals = [{ ...row("g1", "Ship the API", "exceeding", null), variant: "auto" }, { ...row("g3", "Docs", "behind", null), variant: "auto" }, row("g2", "Review turnaround", "behind", null)];
  const auto = { ...health, groups: [{ ...health.groups[0]!, goals }] } as unknown as GoalHealth;
  const out = whatsNext({ health: auto, tree, unreadNotifications: 0, now: new Date("2026-12-21T10:00:00Z"), limit: 10 });
  assert.deepEqual(out.actions.map((a) => [a.goalId, a.kind, a.automatic]), [["g3", "status", true], ["g2", "status", undefined]]);
});

// ─── the timeline ────────────────────────────────────────────────────

const NOW = new Date("2026-12-21T10:00:00Z");
const period = (label: string, start: string, end: string, state: PeriodState): GoalPeriod => ({ key: `2026-${label}`, label, start, end, state });
const weeks = [
  period("W49", "2026-11-29", "2026-12-05", "filled"),
  period("W50", "2026-12-06", "2026-12-12", "filled"),
  period("W51", "2026-12-13", "2026-12-19", "owed"),
  period("W52", "2026-12-20", "2026-12-26", "current"),
];
const auto = { variant: "auto", cadence: null, source: { widget: "FIRST_PASS_RATE", labelMode: null }, entryCount: 0 };
const saved = [{ week: "W51-2026", capturedAt: "2026-12-19T00:00:00.000Z", goalReadings: { g2: { cumulative: 92 } } }] as never;

test("goalHealthView adds up the periods and says how long is left", () => {
  const v = goalHealthView(withGoals([
    { ...row("g1", "Ship the API", "behind", null), periods: weeks, tier: { tier: "achieved", source: "ai", gradedAt: "2026-12-01" } },
    { ...row("g2", "Review turnaround", "auto", null), ...auto },
  ]), tree, saved, NOW);
  assert.deepEqual(v.timeline.counts, { logged: 2, missing: 1, upcoming: 1, total: 4 });
  assert.deepEqual([v.timeline.sharedDue, v.timeline.daysLeft, v.timeline.word], [null, 4, "week"]);
  assert.deepEqual([v.timeline.start, v.timeline.end, v.timeline.today], ["2026-11-29", "2027-06-30", "2026-12-21"]);
  assert.deepEqual(v.timeline.gradedBy, { ai: 1, manager: 0 });
  const [a, b] = v.objectives[0]!.goals;
  assert.deepEqual([a!.automatic, a!.runs!.map((x) => x.state), a!.reading], [false, ["logged", "missing", "upcoming"], null]);
  assert.deepEqual([b!.automatic, b!.runs, b!.counts, b!.reading], [true, null, null, { text: "92%", asOf: "W51" }]);
});

test("goalHealthView names the shared due date, not the end of the last week", () => {
  const due = "2026-12-23"; // Wednesday, inside W52
  const l2s = tree.l1s[0]!.l2s.filter((g) => g.id === "g1").map((g) => ({ ...g, dueDate: due }));
  const one = { ...tree, l1s: [{ ...tree.l1s[0]!, l2s }] };
  const filled = [{ ...weeks[3]!, state: "filled" as const }];
  const t = goalHealthView(withGoals([{ ...row("g1", "A", "on-pace", null), periods: filled }]), one, [], NOW).timeline;
  assert.deepEqual([t.sharedDue, t.daysLeft, t.end], [due, 2, "2026-12-26"]);
});

test("goalHealthView shortens a reading written as a sentence", () => {
  const long = [{ week: "W51-2026", capturedAt: "2026-12-19T00:00:00.000Z", goalReadings: {} }] as never;
  const packet = { ...row("g2", "Review turnaround", "auto", null), ...auto, reading: "word ".repeat(200), readingAsOf: "2026-12-20T00:00:00.000Z" };
  const text = goalHealthView(withGoals([packet]), tree, long, NOW).objectives[0]!.goals[0]!.reading!.text;
  assert.ok(text.length <= 60 && text.endsWith("…"));
});

test("goalHealthView copes with goals that have no dates", () => {
  const undated = { ...tree, l1s: [{ ...tree.l1s[0]!, l2s: tree.l1s[0]!.l2s.map((g) => ({ ...g, startDate: "", dueDate: "" })) }] };
  const none = goalHealthView(withGoals([row("g1", "Ship the API", "on-pace", null)]), undated, [], NOW).timeline;
  assert.deepEqual([none.start, none.end, none.daysLeft, none.sharedDue], [null, null, null, null]);
  assert.equal(goalHealthView(withGoals([{ ...row("g1", "A", "behind", null), periods: weeks }]), undated, [], NOW).objectives[0]!.goals[0]!.runs!.length, 3);
});

test("goalListView says where each goal stands", () => {
  const goals = goalListView(tree, true, withGoals([row("g3", "Docs", "behind", null)])).objectives[0]!.goals;
  assert.deepEqual(goals.map((g) => [g.id, g.status]), [["g1", null], ["g2", null], ["g3", "behind"]]);
});

const nextFor = (id: string, dueDate: string, extra: object) => {
  const l2s = [{ ...tree.l1s[0]!.l2s[0]!, id, dueDate }];
  const out = whatsNext({
    health: withGoals([{ ...row(id, "Goal", "on-pace", null), ...extra }]),
    tree: { ...tree, l1s: [{ ...tree.l1s[0]!, l2s }] }, unreadNotifications: 0, now: NOW, limit: 10,
  });
  return out.actions[0] ?? null;
};

test("whatsNext groups each goal by what it needs", () => {
  const owed = nextFor("a", "2027-06-30", { status: "exceeding", statusLabel: "Exceeding", logged: { done: 2, due: 5, owed: 3 } })!;
  assert.deepEqual([owed.group, owed.missing, owed.message], ["overdue", 3, "Exceeding. 3 weeks missing"]);
  assert.equal(nextFor("a", "2026-12-19", { status: "not-logged", entryCount: 0 })!.group, "overdue");
  assert.equal(nextFor("a", "2026-12-19", { entryCount: 4 }), null);
  assert.equal(nextFor("a", "2026-12-25", { periods: weeks.slice(0, 2) }), null, "everything is logged");
  assert.equal(nextFor("a", "2026-12-25", { ...auto, status: "auto" }), null, "measured automatically");
  const open = nextFor("a", "2026-12-25", { periods: [weeks[0], weeks[3]] })!;
  assert.deepEqual([open.group, open.message], ["due_soon", "This week isn't logged yet. Due in 4 days."]);
  assert.equal(nextFor("a", "2027-06-30", { status: "not-logged", entryCount: 0 })!.group, "other");
  assert.equal(nextFor("a", "2027-06-30", { status: "behind", statusReason: "Graded Not achieved" })!.group, "other");
  assert.equal(nextFor("a", "2026-12-25", { status: "needs-setup", readiness: "delegated" }), null);
});

test("whatsNext counts its groups before the limit", () => {
  const out = whatsNext({ health, tree, unreadNotifications: 2, now: NOW, limit: 1 });
  assert.deepEqual([out.actions.length, out.groups], [1, { plan: 0, overdue: 1, due_soon: 0, other: 2 }]);
});

const planned = (id: string, due: string | null, doneAt: Date | null = null) => ({ id, title: `Do ${id}`, due, doneAt });
const activePlan = { status: "active" as const, goals: [
  { goalId: "g1", tier: "achieved" as const, actions: [planned("soon", "2026-12-23"), planned("later", "2027-02-01"), planned("undated", null)] },
  { goalId: "g2", tier: "achieved" as const, actions: [planned("late", "2026-12-18"), planned("done", "2026-12-01", new Date())] },
] };

test("whatsNext starts with the completion plan: late actions, then the ones coming up", () => {
  const next = (plan: Parameters<typeof whatsNext>[0]["plan"]) => whatsNext({ health, tree, plan, unreadNotifications: 0, now: NOW, limit: 10 });
  const out = next(activePlan);
  assert.deepEqual(out.actions.map((a) => a.actionId ?? a.goalId), ["late", "soon", "g3", "g2"]);
  assert.deepEqual(out.actions[0], {
    goalId: "g2", goalTitle: "Review turnaround", kind: "plan", group: "plan", actionId: "late", actionTitle: "Do late",
    due: "2026-12-18", late: true, message: "Late by 3 days.",
  });
  assert.equal(out.actions[1]!.message, "Due Wed 23 Dec, in 2 days.");
  assert.deepEqual(out.plan, { status: "active", done: 1, open: 4, late: 1 });
  const draft = next({ ...activePlan, status: "draft" });
  assert.deepEqual([draft.plan!.status, draft.groups.plan], ["draft", 0]);
  assert.equal(next(null).plan, null);
});

test("goalDetailView marks the periods that can be logged", () => {
  const can = (widget: string, extra: object = {}) => goalDetailView({
    detail: { goal: { id: "g1" } } as never, spec: { widget, manual: { cadence: "weekly" } },
    health: withGoals([{ ...row("g1", "Ship the API", "behind", null), periods: weeks, ...extra }]), tree, snapshots: [], entries: [], files: [], now: NOW,
  }).timeline.periods!.filter((p) => p.canLog).map((p) => p.label);
  assert.deepEqual(can("COUNTER"), ["W51", "W52"]);
  assert.deepEqual(can("COMPOSED"), ["W51", "W52"]);
  assert.deepEqual(can("DATE_LOG"), ["W52"]);
  assert.deepEqual(can("RECURRING_MILESTONE"), ["W52"]);
  assert.deepEqual(can("COUNTER", { readiness: "delegated" }), []);
});

test("goalDetailView sends a long timeline as runs, plus the periods that need a row", () => {
  const day = (i: number) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
  const today = 354; // 21 Dec
  const days = Array.from({ length: 365 }, (_, i) =>
    period(day(i), day(i), day(i), i === 40 ? "owed" : i < today ? "filled" : i === today ? "current" : "future"));
  const { timeline: t } = goalDetailView({
    detail: { goal: { id: "g1" } } as never, spec: { widget: "COUNTER" }, tree, snapshots: [], entries: [], files: [], now: NOW,
    health: withGoals([{ ...row("g1", "Daily", "behind", null), cadence: "daily", periods: days }]),
  });
  assert.deepEqual(t.periods!.map((p) => p.label), [day(40), day(354), day(355)]);
  assert.equal(t.counts!.logged, 353);
  assert.deepEqual(t.runs!.map((r) => r.state), ["logged", "missing", "logged", "upcoming"]);
  const short = goalDetailView({ detail: { goal: { id: "g1" } } as never, spec: { widget: "COUNTER" }, tree, snapshots: [], entries: [], files: [], now: NOW,
    health: withGoals([{ ...row("g1", "Weekly", "behind", null), periods: weeks }]) }).timeline;
  assert.deepEqual([short.runs, short.periods!.length], [null, 4]);
});

test("goalDetailView gives the end date, the days left and how to log", () => {
  const v = goalDetailView({ detail: { goal: { id: "g1" } } as never, spec: { widget: "COUNTER" }, health, tree, snapshots: [], entries: [], files: [], now: NOW });
  assert.deepEqual([v.timeline.dueDate, v.timeline.daysLeft, v.timeline.periods, v.timeline.delegated], ["2026-12-25", 4, null, false]);
  assert.equal(v.howToLog.logWith, "record_reading");
});

test("goalDetailView replaces the raw entries with what was submitted", () => {
  const v = goalDetailView({
    detail: { goal: { id: "g1" }, entries: [{ note: "raw" }], evidence: [{ text: "raw" }], entryCount: 1 } as never,
    spec: { widget: "FREE_TEXT", manual: { cadence: "weekly" } }, health, tree, snapshots: [], files: [], now: NOW,
    entries: [{ id: "e", ts: Date.parse("2026-12-20T09:00:00Z"), value: "Paired on the API", note: null, source: "widget" }],
  });
  assert.equal(v.submissions.list[0]!.items[0]!.text, "Paired on the API");
  assert.equal("entries" in v || "evidence" in v, false);
  assert.equal(v.entryCount, 1);
});

// ─── tools through a real MCP client ────────────────────────────────

const principal: McpPrincipal = {
  userId: new ObjectId(),
  orgId: new ObjectId(),
  user: { status: "active", role: "dev", roles: ["dev"] } as unknown as User,
  tokenId: new ObjectId(),
  scopes: ["goals:read"],
};

const seen: Array<{ fn: string; userId: string }> = [];
const data: McpData = {
  async goalTree(p) { seen.push({ fn: "goalTree", userId: p.userId.toHexString() }); return tree; },
  async goalHealth() { return health; },
  async goalInputs() { return []; },
  async goalFiles() { return []; },
  async goalContextAnswers() { return {}; },
  async goalDetail(_p, goalId) {
    if (goalId !== "g1") throw new HttpError(404, "not_found", "No such goal for this report.");
    return { goal: { id: "g1", title: "Ship the API" } } as never;
  },
  async goalSpec() { return null; },
  async listEvidence(_p, limit) { return [{ id: "mr-1", kind: "merged-pr", ref: "!1", title: "PR", date: "Dec 1", impact: "", starredAt: "2026-12-01T00:00:00.000Z" }].slice(0, limit); },
  async listSnapshots() { return []; },
  async listNotifications(_p, unreadOnly) { return unreadOnly ? [] : [{ id: "n", kind: "x", title: "t", body: "b", createdAt: "2026-12-01T00:00:00.000Z", read: true }]; },
  async countUnreadNotifications() { return 0; },
  async listPastCycles() { return []; },
  async pastCycle() { return null; },
};

async function connect(override: Partial<McpData> = {}) {
  const audits: Array<{ action: string; targetId?: string | null; after?: unknown }> = [];
  const server = createMcpServer(principal, { ...data, ...override }, { clientName: "test", ip: null, ua: null }, {
    now: () => new Date("2026-12-21T10:00:00Z"),
    audit: async (entry) => { audits.push(entry); },
  });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "1" });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  return { client, audits, close: () => Promise.all([client.close(), server.close()]) };
}

function parse(result: unknown): unknown {
  const r = result as { content: Array<{ type: string; text: string }> };
  return JSON.parse(r.content.at(-1)!.text);
}

test("without agents, lists the seventeen read-only tools", async () => {
  const { client, close } = await connect();
  const { tools } = await client.listTools();
  assert.deepEqual(
    tools.map((t) => t.name).sort(),
    [
      "check_goal_plan", "compare_cycles", "compare_goals", "gap_to_next_tier", "get_goal", "get_period", "goal_health", "list_entries", "list_evidence",
      "list_goals", "list_notifications", "list_past_cycles", "list_snapshots", "preview_tracker", "progress_report", "read_plan_document", "whats_next",
    ],
  );
  for (const t of tools) assert.equal(t.annotations?.readOnlyHint, true, t.name);
  await close();
});

test("tools read the principal's data and write one audit row per call", async () => {
  const { client, audits, close } = await connect();
  const goals = parse(await client.callTool({ name: "list_goals", arguments: {} })) as { totals: { goals: number } };
  assert.equal(goals.totals.goals, 3);
  assert.equal(seen.at(-1)!.userId, principal.userId.toHexString());

  const next = parse(await client.callTool({ name: "whats_next", arguments: { limit: 1 } })) as { actions: unknown[]; more: number };
  assert.equal(next.actions.length, 1);
  assert.equal(next.more, 1);

  const ev = parse(await client.callTool({ name: "list_evidence", arguments: {} })) as { evidence: unknown[] };
  assert.equal(ev.evidence.length, 1);

  await new Promise((r) => setImmediate(r));
  assert.deepEqual(audits.map((a) => [a.action, a.targetId]), [
    ["mcp.tool_call", "list_goals"],
    ["mcp.tool_call", "whats_next"],
    ["mcp.tool_call", "list_evidence"],
  ]);
  assert.equal((audits[0]!.after as { ok: boolean }).ok, true);
  await close();
});

test("goal health still answers when snapshots can't be read", async () => {
  const { client, close } = await connect({ listSnapshots: async () => { throw new Error("down"); } });
  const out = parse(await client.callTool({ name: "goal_health", arguments: {} })) as { objectives: unknown[] };
  assert.equal(out.objectives.length, 1);
  await close();
});

test("a missing goal comes back as a tool error, not a crash", async () => {
  const { client, audits, close } = await connect();
  const res = (await client.callTool({ name: "get_goal", arguments: { goal_id: "nope" } })) as { isError?: boolean; content: Array<{ text: string }> };
  assert.equal(res.isError, true);
  assert.match(res.content[0]!.text, /No such goal/);
  await new Promise((r) => setImmediate(r));
  assert.equal((audits[0]!.after as { ok: boolean }).ok, false);
  await close();
});

test("arguments outside the schema are rejected", async () => {
  const { client, close } = await connect();
  const res = (await client.callTool({ name: "whats_next", arguments: { limit: 500 } })) as { isError?: boolean };
  assert.equal(res.isError, true);
  await close();
});
