import test from "node:test";
import assert from "node:assert/strict";
import {
  buildSubmissionsModel,
  goalColumns,
  goalRows,
  nextToFill,
  periodDates,
  stripPeriods,
  timingOf,
} from "./submissions-model.js";

const at = (iso) => Date.parse(iso);
const NOW = at("2026-04-15T12:00:00Z");

const counter = { widget: "COUNTER", kind: "manual", manual: { cadence: "monthly", unit: "reviews" } };
const plan = {
  widget: "COMPOSED",
  kind: "manual",
  fields: [
    { id: "f1", kind: "text", label: "Outcome" },
    { id: "f2", kind: "checkbox", label: "Finished" },
  ],
  composed: {
    cadence: "monthly",
    cycleStart: "2026-01-01",
    cycleEnd: "2026-06-30",
    prompt: "Log the month",
    periods: [
      { label: "Kickoff", detail: { deliverables: [{ label: "Plan document" }] } },
      { label: "Pilot", dueAt: "2026-02-10" },
    ],
  },
};

function build(spec, entries, extra = {}) {
  const goal = { id: "g1", title: "A goal", ...extra.goal };
  return buildSubmissionsModel({
    goals: [{ goal, spec, objective: { id: "o1" }, expected: ">= 4 reviews" }],
    entriesByGoal: { g1: entries },
    now: NOW,
    ...extra.args,
  });
}
const byKey = (m, key) => m.goals[0].periods.find((p) => p.key === key);

test("a period is in time, late, missing or open by when it was first saved", () => {
  const m = build(counter, [
    { ts: at("2026-01-10"), createdAt: at("2026-01-10"), value: 3 },
    { ts: at("2026-01-20"), createdAt: at("2026-03-01"), value: 2 },
    { ts: at("2026-02-14"), createdAt: at("2026-03-05"), value: 4 },
  ]);
  assert.equal(byKey(m, "2026-01").submission.timing, "in_time");
  assert.equal(byKey(m, "2026-01").submission.summary, "5 reviews in 2 entries");
  assert.equal(byKey(m, "2026-02").submission.timing, "late");
  assert.equal(byKey(m, "2026-03").state, "missing");
  assert.equal(byKey(m, "2026-04").state, "open");
  assert.equal(byKey(m, "2026-05").state, "upcoming");
  assert.deepEqual(m.counts, { sent: 2, sentPeriods: 2, inTime: 1, late: 1, unknown: 0, missing: 1, open: 1, settled: 0, due: 3 });
  assert.equal(nextToFill(m.goals).key, "2026-03");
});

test("without a server save time the timing is unknown, never claimed as in time", () => {
  assert.equal(timingOf([{ ts: 1 }], 10).timing, "unknown");
  assert.equal(timingOf([{ ts: 1, createdAt: 20 }, { ts: 1 }], 10).timing, "unknown");
  assert.equal(timingOf([{ createdAt: 10 }], 10).timing, "in_time");
  assert.equal(timingOf([{ createdAt: 11 }], 10).timing, "late");
});

test("a plan record belongs to the period it names, and its newest save is what was sent", () => {
  const save = (createdAt, values, evidence = {}) => ({
    ts: at("2026-01-16"), createdAt: at(createdAt), value: { periodKey: "2026-01", values, evidence },
  });
  const m = build(plan, [
    save("2026-01-20", { f1: "Draft" }),
    save("2026-02-20", { f1: "Signed off", f2: true }, { f1: "See https://example.com/doc." }),
  ]);
  const p = byKey(m, "2026-01");
  assert.equal(p.title, "Kickoff");
  assert.equal(p.due, "Plan document");
  assert.equal(p.submission.timing, "in_time");
  assert.equal(p.submission.saves, 2);
  assert.equal(p.submission.summary, "Signed off");
  assert.deepEqual(p.submission.links, ["https://example.com/doc"]);
});

test("the plan's own due day and a shared goal's grace decide lateness", () => {
  const entry = { ts: at("2026-02-14"), createdAt: at("2026-02-11T09:00:00Z"), value: { periodKey: "2026-02", values: { f1: "x" } } };
  assert.equal(byKey(build(plan, [entry]), "2026-02").submission.timing, "late");
  const shared = build(plan, [entry], { goal: { assigned: { graceHours: 24, timeZone: "UTC" } } });
  assert.equal(byKey(shared, "2026-02").submission.timing, "in_time");
});

test("the deadline is midnight in the person's zone", () => {
  // 22:30 UTC on 31 Jan is already February in Cairo (UTC+2).
  const entry = { ts: at("2026-01-15"), createdAt: at("2026-01-31T22:30:00Z"), value: 1 };
  assert.equal(byKey(build(counter, [entry]), "2026-01").submission.timing, "in_time");
  assert.equal(byKey(build(counter, [entry], { args: { timeZone: "Africa/Cairo" } }), "2026-01").submission.timing, "late");
});

test("files and GitHub work attach to their period but are not a submission", () => {
  const m = build(counter, [], {
    args: {
      filesByGoal: { g1: [{ id: "a", name: "report.pdf", periodKey: "2026-03" }, { id: "b", name: "loose.pdf", periodKey: null }] },
      links: [
        { goalId: "g1", status: "linked", periodKey: "2026-03", repo: "o/r", issueNumber: 7, issueUrl: "https://github.com/o/r/issues/7", state: { issueState: "open", linkedPrs: [{ prId: 9, number: 12, state: "merged" }] } },
        { goalId: "other", status: "linked", periodKey: "2026-03", issueUrl: "x", state: {} },
      ],
    },
  });
  const p = byKey(m, "2026-03");
  assert.equal(p.state, "missing");
  assert.deepEqual(p.files.map((f) => f.id), ["a"]);
  assert.equal(p.work.issues.length, 1);
  assert.equal(p.work.prs[0].number, 12);
  assert.deepEqual(m.goals[0].looseFiles.map((f) => f.id), ["b"]);
  assert.deepEqual(goalRows(m.goals[0], "in_time"), []);
});

test("settled periods and automatic goals owe nothing", () => {
  const m = build(counter, [], { args: { locks: { "g1::2026-01": true } } });
  assert.equal(byKey(m, "2026-01").state, "settled");
  assert.equal(m.counts.missing, 2);
  assert.equal(stripPeriods(m.goals).length, 3);

  const auto = build({ widget: "MERGED_COUNT", kind: "auto", source: {} }, []);
  assert.equal(auto.goals[0].auto, true);
  assert.equal(auto.counts.missing + auto.counts.open, 0);
});

test("a goal with no periods is one record, or one item per entry", () => {
  const list = (done) => ({ ts: NOW, createdAt: NOW, value: { items: [{ label: "Ship", done }] } });
  const one = build({ widget: "MILESTONE", kind: "manual", manual: { cadence: "milestone" } }, [list(false), list(true)]);
  assert.equal(one.goals[0].periods.length, 1);
  assert.equal(one.goals[0].periods[0].submission.summary, "1 of 1 done");
  assert.equal(one.goals[0].periods[0].submission.timing, null);

  const journal = { widget: "FREE_TEXT", kind: "manual", manual: { cadence: "continuous" } };
  assert.equal(build(journal, [{ ts: 1, value: "a" }, { ts: 2, value: "b" }]).goals[0].periods.length, 2);
  assert.equal(build(journal, []).goals[0].periods[0].state, "open");
});

test("a goal's rows run newest first, with missing periods in their place", () => {
  const m = build(counter, [
    { ts: at("2026-01-10"), createdAt: at("2026-01-10"), value: 3 },
    { ts: at("2026-03-14"), createdAt: at("2026-04-05"), value: 4 },
  ]);
  const rows = (show) => goalRows(m.goals[0], show).map((p) => [p.key, p.state]);
  assert.deepEqual(rows(), [["2026-04", "open"], ["2026-03", "sent"], ["2026-02", "missing"], ["2026-01", "sent"]]);
  assert.deepEqual(rows("missing"), [["2026-02", "missing"]]);
  assert.deepEqual(rows("late"), [["2026-03", "sent"]]);
});

test("columns put submitted goals before automatic ones, and a filter drops goals with no match", () => {
  const mine = build(counter, []).goals[0];
  const auto = { ...build({ widget: "MERGED_COUNT", kind: "auto", source: {} }, []).goals[0], id: "g2" };
  assert.deepEqual(goalColumns([auto, mine]).map((c) => c.goal.id), ["g1", "g2"]);
  assert.deepEqual(goalColumns([auto, mine], "missing").map((c) => c.goal.id), ["g1"]);
  assert.deepEqual(goalColumns([auto, mine], "late"), []);
});

test("period dates read as days", () => {
  assert.equal(periodDates({ start: at("2026-11-29"), end: at("2026-12-06") }), "29 Nov to 5 Dec");
  assert.equal(periodDates({ start: at("2026-12-06"), end: at("2026-12-13") }), "6 to 12 Dec");
});

test("goals that need the person come first, up-to-date ones after, automatic ones last", () => {
  const owing = build(counter, []).goals[0];
  const goal = (id, counts, extra = {}) => ({ ...owing, id, periods: [], counts: { ...owing.counts, missing: 0, sent: 3, ...counts }, ...extra });
  const FACTS = { behind: { status: "behind" }, over: { status: "on-pace", verdict: "over_limit" }, empty: {} };
  const list = [goal("auto", {}, { auto: true }), goal("done", {}), goal("behind", {}), goal("over", {}), goal("empty", { sent: 0 }), goal("parts", { sent: 0 }), goal("owes", { missing: 1 })];
  const cols = goalColumns(list, "all", (id) => FACTS[id] ?? { status: "on-pace", verdict: "met" });
  assert.deepEqual(cols.map((c) => [c.goal.id, c.group]), [
    ["behind", "attention"], ["over", "attention"], ["empty", "attention"], ["owes", "attention"], ["done", "done"], ["parts", "done"], ["auto", "auto"],
  ]);
});
