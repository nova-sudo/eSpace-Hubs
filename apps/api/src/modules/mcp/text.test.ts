import assert from "node:assert/strict";
import test from "node:test";
import { goalText, goalsText, healthText, nextText } from "./text.js";

type Health = Parameters<typeof healthText>[0];
type Row = Health["objectives"][number]["goals"][number];

const row = (extra: object) => ({
  id: "g", title: "Goal", status: "on-pace", statusLabel: "Up to date", tier: null, reason: null,
  automatic: false, counts: null, runs: null, reading: null, ...extra,
}) as unknown as Row;
const tier = (t: string, source = "ai") => ({ tier: t, source, gradedAt: "2026-12-14" });
const health = (goals: Row[], timeline: object = {}) => ({
  timeline: {
    daysLeft: 8, sharedDue: "2026-12-31", end: "2026-12-31", word: "week",
    counts: { logged: 8, missing: 2, upcoming: 2, total: 12 }, gradedBy: { ai: 1, manager: 0 }, ...timeline,
  },
  objectives: [{ id: "o", title: "Delivery", goals }],
}) as unknown as Health;

const behind = row({
  title: "Raise merged PR throughput", status: "behind", statusLabel: "Behind", tier: tier("achieved"),
  counts: { logged: 8, missing: 2, upcoming: 2, total: 12 },
});

test("healthText reads as a short report", () => {
  assert.equal(healthText(health([
    behind,
    row({ title: "First-Review Pass Rate", status: "auto", statusLabel: "Automatic", automatic: true, reading: { text: "92%", asOf: "W51" } }),
    row({ title: "Dev Environment Restoration", status: "delegated", statusLabel: "Delegated" }),
  ])), `2 weeks missing. 8 days left.
Logged 8/12. Missing 2. Still to come 2. Graded 1/3, by AI.

Raise merged PR throughput: 8/12 logged, 2 missing. Behind. Achieved.
First-Review Pass Rate: 92% (W51). Automatic. No grade yet.
Dev Environment Restoration: Delegated. No grade yet.`);
});

test("healthText puts the worst first and stays under 25 lines", () => {
  const goals = [...Array.from({ length: 40 }, (_, i) => row({ title: `Goal ${i}` })), behind];
  const lines = healthText(health(goals)).split("\n");
  assert.ok(lines.length <= 25);
  assert.match(lines[3]!, /^Raise merged PR throughput/);
  assert.match(lines.at(-1)!, /^and \d+ more goals$/);
});

test("healthText copes with no goals, no periods and different due dates", () => {
  assert.equal(healthText(health([])), "No goals yet.");
  const none = { logged: 0, missing: 0, upcoming: 0, total: 0 };
  const text = healthText(health([row({})], { counts: none, sharedDue: null, gradedBy: { ai: 0, manager: 0 } }));
  assert.equal(text.split("\n").slice(0, 2).join("|"), "Nothing missing. Next goal ends in 8 days.|Graded 0/1.");
});

const period = (label: string, start: string, end: string, state = "owed") => ({ key: label, label, start, end, state, canLog: true });
const detail = (timeline: object, extra: object = {}) => ({
  goal: { id: "g1", title: "Raise merged PR throughput" },
  spec: { tiers: [{ key: "over_achieved", criterion: "At least 6 a week" }] },
  ai: { tier: "achieved", reasoning: "Mostly four a week.", gradedAt: "2026-12-14T09:00:00Z" }, manager: null,
  timeline: {
    dueDate: "2026-12-31", daysLeft: 8, word: "week", counts: { logged: 8, missing: 2, upcoming: 2, total: 12 },
    periods: [period("W46", "2026-11-08", "2026-11-14"), period("W48", "2026-11-22", "2026-11-28")],
    reading: null, automatic: false, delegated: false, ...timeline,
  },
  submissions: { list: [], earlier: 0 }, howToLog: { needs: [], parts: [] }, claims: [],
  ...extra,
}) as unknown as Parameters<typeof goalText>[0];

test("goalText names what is missing, the next level and the end", () => {
  assert.equal(goalText(detail({})), `Raise merged PR throughput
Achieved, graded by AI. Mostly four a week.
Next, Over achieved: At least 6 a week
Logged 8/12. Missing 2. Still to come 2.
Missing: W46 (8 to 14 Nov), W48 (22 to 28 Nov)
Ends 31 Dec 2026. 8 days left.`);
});

test("goalText names what is missing from the setup and what the manager said", () => {
  const claim = { status: "declined", subjectLabel: "On-call cover", text: "Covered nights.", decision: { note: "Link the rota." } };
  const text = goalText(detail({}, { howToLog: { needs: [{ text: "Add the runbook link for Production" }], parts: [{ label: "Demos" }] }, claims: [claim] }));
  assert.match(text, /^Still needed from you: Add the runbook link for Production\.$/m);
  assert.match(text, /^Logged by hand: Demos\.$/m);
  assert.match(text, /^Your manager didn't confirm: On-call cover\. Covered nights\. They said: Link the rota\.$/m);
});

test("goalText lists the latest submissions", () => {
  const s = (n: number, extra: object = {}) => ({
    key: `k${n}`, label: `W${n}`, start: "2026-11-22", end: "2026-11-28", title: null, done: null, total: null, unit: null, summary: null, ...extra,
  });
  const list = [
    s(50, { title: "W24 Sign-off", done: true, summary: "Signed off by\nthe lead." }), s(49, { title: "Report", done: false }),
    s(48, { total: 5, unit: "merged PRs", summary: "Search filters" }), s(47, { label: null, end: "2026-11-22", summary: "P1" }), s(46), s(45), s(44),
  ];
  assert.match(goalText(detail({}, { submissions: { list, earlier: 2 } })), new RegExp(`
Latest submissions:
- W24 Sign-off \\(22 to 28 Nov\\): Finished. Signed off by the lead.
- W49 Report \\(22 to 28 Nov\\): Not finished.
- W48 \\(22 to 28 Nov\\): 5 merged PRs. Search filters
- 22 Nov: P1
- W46 \\(22 to 28 Nov\\)
and 4 earlier$`));
  assert.doesNotMatch(goalText(detail({})), /submissions/);
});

test("goalText shortens a long list and joins dates across months", () => {
  const periods = Array.from({ length: 13 }, (_, i) => period(`W${i}`, "2026-10-29", "2026-11-04"));
  assert.match(goalText(detail({ periods })), /W0 \(29 Oct to 4 Nov\).*W9 \(29 Oct to 4 Nov\) and 3 more$/m);
});

test("goalText for goals with nothing to log", () => {
  const none = { counts: null, periods: null };
  assert.match(goalText(detail({ ...none, automatic: true, reading: { text: "92%", asOf: "W51" } })), /^Measured automatically: 92% \(W51\)\.$/m);
  assert.match(goalText(detail({ ...none, automatic: true })), /^Measured automatically\.$/m);
  const other = goalText(detail({ ...none, delegated: true, dueDate: null, daysLeft: null }, { ai: null }));
  assert.match(other, /^No grade yet\.$/m);
  assert.match(other, /^Someone else judges this goal\.$/m);
  assert.doesNotMatch(other, /Ends|null|undefined/);
  assert.match(goalText(detail(none, { spec: null })), /^No tracker yet\.$/m);
});

test("goalsText lists goals under their objective", () => {
  const g = (title: string, extra: object) => ({ title, dueDate: "2026-12-31", statusLabel: "Behind", tier: null, ...extra });
  const text = goalsText({
    objectives: [{ title: "Delivery", weightage: 60, goals: [g("One", { tier: tier("achieved", "manager") })] }],
    sharedGoals: [g("Two", { statusLabel: null })], totals: { goals: 1, objectives: 1, sharedGoals: 1 },
  } as unknown as Parameters<typeof goalsText>[0]);
  assert.equal(text, `2 goals, all due 31 Dec 2026.

Delivery (60%)
- One: Behind. Achieved, by your manager.

Shared by your manager
- Two: No grade yet.`);
});

test("nextText prints its groups, or that all is done", () => {
  const act = (group: string, goalTitle: string | null, message: string) => ({ group, goalTitle, message });
  const next = (actions: object[], groups: object, more = 0) => ({ actions, groups, more }) as unknown as Parameters<typeof nextText>[0];
  assert.equal(nextText(next([act("overdue", "A", "Behind. 2 weeks missing"), act("other", null, "3 unread notifications.")], { overdue: 1, due_soon: 0, other: 1 }, 2)),
    `1 overdue.

Overdue
- A: Behind. 2 weeks missing

Other
- 3 unread notifications.

and 2 more`);
  const plan = { ...act("plan", "Restore environments", "Late by 3 days."), actionId: "act-1", actionTitle: "Write the runbook" };
  assert.equal(nextText({ ...next([plan], { plan: 1, overdue: 0, due_soon: 0, other: 0 }), plan: { status: "active", done: 0, open: 1, late: 1 } }),
    "1 overdue.\n\nIn your plan\n- Write the runbook, for Restore environments: Late by 3 days.");
  assert.equal(nextText(next([], { overdue: 0, due_soon: 0, other: 0 })), "You're all caught up.");
});
