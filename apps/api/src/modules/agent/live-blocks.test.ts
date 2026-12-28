import assert from "node:assert/strict";
import { test } from "node:test";
import type { TeamHealth } from "../mcp/team-data.js";
import type { TargetStanding } from "../mcp/standing.js";
import { goalBoard, goalWeights, goalYear, teamGrid, type Filled, type GoalFacts } from "./live-blocks.js";

const NOW = new Date("2026-03-20T10:00:00Z");
const period = (label: string, month: string, state: string) => ({ key: month, label, start: `${month}-01`, end: `${month}-28`, state });
const row = (id: string, over: object = {}) => ({
  id, title: `Goal ${id}`, status: "on-pace", statusLabel: "Up to date", statusTone: "mint", statusReason: null, readiness: "ready",
  variant: "manual", logged: null, periods: null, source: null, reading: null, readingAsOf: null, entryCount: 0, needs: [], tier: null, ...over,
});
const standing = (over: object = {}) => ({ have: 4, need: 12, op: ">=", unit: "sessions", label: "Behind target", tone: "peach", span: "cycle", text: "Behind target: 4 of 12 sessions.", ...over }) as unknown as TargetStanding;

function facts(rows: ReturnType<typeof row>[], { standings = {}, weights = {}, snapshots = [] }: { standings?: Record<string, TargetStanding>; weights?: Record<string, number>; snapshots?: unknown[] } = {}): GoalFacts {
  const l1 = { id: "o", title: "Grow", weightage: 100, l2s: rows.map((r) => ({ id: r.id, title: r.title, weightage: weights[r.id] ?? 0, dueDate: "2026-12-31" })) };
  return { tree: { l1s: [l1], assigned: [], updatedAt: null }, health: { groups: [{ l1, goals: rows }] }, standings: new Map(Object.entries(standings)), snapshots, now: NOW } as unknown as GoalFacts;
}
const drawn = <B>(f: Filled<B> | string): Filled<B> => {
  assert.ok(typeof f !== "string", String(f));
  return f;
};

test("each goal stands under the one thing it needs", () => {
  const { block, words } = drawn(goalBoard(facts([
    row("missed", { logged: { done: 1, due: 2, owed: 1 }, statusReason: "Feb has nothing logged" }),
    row("open", { periods: [period("Feb", "2026-02", "filled"), period("Mar", "2026-03", "current"), period("Apr", "2026-04", "future")] }),
    row("bare", { status: "unclassified" }),
    row("runbook", { needs: ["A link to the runbook"], variant: "auto" }),
    row("short", { status: "auto", variant: "auto" }),
    row("judged", { readiness: "delegated", status: "needs-setup" }),
    row("approval", { readiness: "pending-approval", status: "needs-setup" }),
  ], { standings: { short: standing() }, weights: { open: 40, missed: 10 } })));
  const by = Object.fromEntries(block.columns.map((c) => [c.key, c.goals.map((g) => g.id)]));
  assert.deepEqual(by, { log: ["open", "missed"], setup: ["bare", "runbook"], improve: ["short"], leave: ["judged", "approval"] }, "heaviest first");
  const open = block.columns[0]!.goals[0]!;
  assert.equal(open.why, "Mar is open until 28 Mar");
  assert.deepEqual(open.periods.map((p) => p.state), ["logged", "open"], "what is still to come is no chip");
  assert.deepEqual(open.action, { label: "Log it", form: { tool: "open_check_in", args: { goal_id: "open" } } });
  assert.equal(block.columns[2]!.goals[0]!.value, "4 of 12");
  assert.match(words, /Improve it: Goal short \(4 of 12; Behind target/);
});

test("a goal that isn't there is said, not skipped", () => {
  assert.match(goalBoard(facts([row("a")]), ["b"]) as string, /no goal with the id "b"/);
  assert.match(goalBoard(facts([])) as string, /no goals yet/);
});

test("the year holds periods, saved weeks and loose entries, and an empty month is no miss", () => {
  const f = facts([
    row("monthly", { periods: [period("Jan", "2026-01", "filled"), period("Feb", "2026-02", "owed"), period("Mar", "2026-03", "current"), period("Apr", "2026-04", "future")] }),
    row("ci", { variant: "auto", source: { widget: "BUILD_PASS_RATE", labelMode: null } }),
    row("loose", { entryCount: 1 }),
  ], {
    standings: { ci: standing({ have: 84, need: 90, op: ">=", unit: "%", span: null }) },
    snapshots: [["W3-2026", 95], ["W7-2026", 84]].map(([week, v]) => ({ week, goalReadings: { ci: { cumulative: v } } })),
  });
  const { block } = drawn(goalYear(f, new Map([["loose", [{ id: "e", ts: Date.parse("2026-02-03"), value: 1, note: null, source: "manual" }]]]) as never));
  const states = (i: number) => block.rows[i]!.cells.slice(0, 4).map((c) => c.state);
  assert.deepEqual(states(0), ["good", "missed", "open", "ahead"]);
  assert.deepEqual(block.rows[0]!.cells[1]!.log, { period: "2026-02", date: "2026-02-28" }, "what to log it for");
  assert.deepEqual(states(1), ["good", "missed", "none", "ahead"], "against its target");
  assert.deepEqual(block.rows[1]!.cells[1]!.lines, ["W7: 84%"]);
  assert.deepEqual(states(2), ["none", "good", "none", "ahead"]);
});

test("weights are shares of the whole plan, and a sum that is off is said", () => {
  const ok = drawn(goalWeights(facts([row("a"), row("b")], { weights: { a: 70, b: 30 } }))).block;
  assert.deepEqual([ok.objectives[0]!.goals.map((g) => g.share), ok.total, ok.problem], [[70, 30], 100, null]);
  assert.match(drawn(goalWeights(facts([row("a"), row("b")], { weights: { a: 70, b: 20 } }))).block.problem!, /add up to 90/);
  const bare = drawn(goalWeights(facts([row("a", { needs: ["A link to the runbook"] })], { weights: { a: 100 } }))).block.objectives[0]!.goals[0]!;
  assert.deepEqual([bare.label, bare.tone], ["Setup unfinished", "waiting"]);
  assert.match(goalWeights(facts([row("a")])) as string, /None of the user's goals has a weight/);
});

test("a team is its people, those who wait on the manager first", () => {
  const person = (id: string, name: string, behind: number) => ({
    user: { id, displayName: name, level: "Senior", department: null }, summary: { byStatus: { behind }, openDisputes: 0, packet: null },
    groups: [{ l1: { weightage: 100 }, goals: [{ ...row("a"), weightage: 60, tier: { tier: "achieved" } }, { ...row("b"), weightage: 40 }] }],
  }) as unknown as TeamHealth;
  const { block, words } = drawn(teamGrid([person("1", "Aya", 0), person("2", "Omar", 1)], []));
  assert.deepEqual(block.people.map((p) => p.name), ["Omar", "Aya"]);
  assert.deepEqual(block.people[0]!.goals.map((g) => [g.share, g.label]), [[60, "Achieved"], [40, "Not graded"]]);
  assert.match(words, /Omar: 1 achieved, 1 not graded\. Waiting on the manager: 1 goal behind\./);
});
