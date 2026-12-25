import assert from "node:assert/strict";
import test from "node:test";
import type { GoalPeriod, PeriodState } from "../manager/goal-health.js";
import type { SnapshotView } from "./data.js";
import { targetStanding } from "./standing.js";
import { dayDiff, latestReading, periodCounts, periodWord, runsOf, savedReadings, visiblePeriods } from "./timeline.js";

const p = (label: string, start: string, end: string, state: PeriodState): GoalPeriod => ({ key: label, label, start, end, state });
const year = [
  p("W01", "2026-01-04", "2026-01-10", "before"),
  p("W02", "2026-01-11", "2026-01-17", "filled"),
  p("W03", "2026-01-18", "2026-01-24", "settled"),
  p("W04", "2026-01-25", "2026-01-31", "owed"),
  p("W05", "2026-02-01", "2026-02-07", "current"),
  p("W06", "2026-02-08", "2026-02-14", "future"),
];

test("counts add up and never count an optional period", () => {
  assert.deepEqual(periodCounts(year), { logged: 2, missing: 1, upcoming: 2, total: 5 });
});

test("a period starting after the due date is dropped, an owed one never is", () => {
  assert.deepEqual(visiblePeriods(year, "2026-02-03").map((x) => x.label), ["W01", "W02", "W03", "W04", "W05"]);
  assert.deepEqual(visiblePeriods(year, "2026-01-20").map((x) => x.label), ["W01", "W02", "W03", "W04"]);
  assert.equal(visiblePeriods(year, "").length, 6);
});

test("runs join neighbours with one meaning", () => {
  assert.deepEqual(runsOf(year).map((r) => [r.state, r.start, r.end]), [
    ["optional", "2026-01-04", "2026-01-10"],
    ["logged", "2026-01-11", "2026-01-24"],
    ["missing", "2026-01-25", "2026-01-31"],
    ["upcoming", "2026-02-01", "2026-02-14"],
  ]);
});

test("the period word is the goals' own, or check-in when they differ", () => {
  assert.equal(periodWord(["weekly", null, "weekly"]), "week");
  assert.equal(periodWord(["monthly"]), "month");
  assert.equal(periodWord(["quarterly"]), "quarter");
  assert.equal(periodWord(["weekly", "monthly"]), "check-in");
  assert.equal(periodWord(["biweekly"]), "check-in");
  assert.equal(periodWord([]), "check-in");
});

test("day differences ignore the time of day and bad dates", () => {
  assert.equal(dayDiff("2026-12-31", new Date("2026-12-23T23:00:00Z")), 8);
  assert.equal(dayDiff("", new Date()), null);
});

const snap = (week: string, cumulative: number | null, capturedAt = "2026-01-15T00:00:00.000Z") =>
  ({ week, capturedAt, goalReadings: { g1: { cumulative } } }) as unknown as SnapshotView;
const source = (widget: string, labelMode: string | null = null) => ({ widget, labelMode });
const noPacket = { reading: null, asOf: null };

test("the newest reading wins across New Year, whatever the order", () => {
  const list = [snap("W52-2025", 80), snap("W02-2026", 92)];
  for (const s of [list, [...list].reverse()]) {
    assert.deepEqual(latestReading("g1", source("FIRST_PASS_RATE"), s, noPacket), { text: "92%", asOf: "W02" });
  }
});

test("a snapshot without a value falls back to the one before", () => {
  assert.deepEqual(latestReading("g1", source("MERGED_COUNT"), [snap("W03-2026", null), snap("W02-2026", 4)], noPacket),
    { text: "4 merged PRs", asOf: "W02" });
});

test("units follow the tracker, and one without a unit still shows its number", () => {
  const text = (s: ReturnType<typeof source>, v: number) => latestReading("g1", s, [snap("W02-2026", v)], noPacket)?.text ?? null;
  assert.equal(text(source("LABEL_SHARE", "count"), 12), "12 PRs");
  assert.equal(text(source("TURNAROUND"), 19.54), "19.5 h");
  assert.equal(text(source("RESTORE_TIME"), 45), "45 min");
  assert.equal(text(source("DEFECT_RATE"), 0), "0%");
  assert.equal(text(source("REVIEW_ROUNDS"), 2.1), "2.1 comments a PR");
  assert.equal(text(source("LEAD_TIME"), 125), "125 min");
  assert.equal(text(source("BUILD_PASS_RATE"), 87), "87%");
  assert.equal(text(source("DEPLOY_FREQUENCY"), 12), "12 deploys");
  assert.equal(text(source("TICKET_TYPE_SHARE"), 40), "40%");
  assert.equal(text(source("TICKET_TYPE_SHARE", "count"), 6), "6 PRs");
  assert.equal(text(source("SCORECARD"), 72), "72");
  assert.equal(text(source("TICKET_CYCLE"), 50), null, "a count of tickets is not a cycle time");
  assert.equal(latestReading("g1", null, [snap("W02-2026", 5)], noPacket), null);
});

test("a newer review packet's reading wins, an older one doesn't", () => {
  const at = (asOf: string) => latestReading("g1", source("FIRST_PASS_RATE"), [snap("W02-2026", 92)], { reading: "95%", asOf });
  assert.deepEqual(at("2026-01-20T08:00:00.000Z"), { text: "95%", asOf: "2026-01-20" });
  assert.deepEqual(at("2026-01-10T08:00:00.000Z"), { text: "92%", asOf: "W02" });
});

test("every saved week is there, oldest first, and a count of something else says so", () => {
  const weeks = [snap("W02-2026", 92), snap("W01-2026", null), snap("W52-2025", 80)];
  assert.deepEqual(savedReadings("g1", source("BUILD_PASS_RATE"), weeks), {
    weeks: [{ week: "W52-2025", value: 80, text: "80%" }, { week: "W02-2026", value: 92, text: "92%" }], note: null,
  });
  const counted = savedReadings("g1", source("TICKET_CYCLE"), weeks)!;
  assert.deepEqual(counted.weeks, []);
  assert.match(counted.note!, /how many tickets/);
  assert.equal(savedReadings("g1", null, weeks), null);
});

test("the number against its target: added up, by the period, or as measured", () => {
  const now = Date.parse("2026-12-25T10:00:00Z");
  const e = (d: string, value: unknown) => ({ id: d, ts: Date.parse(`${d}T12:00:00Z`), value, note: null, source: "manual" });
  const at = (widget: string, value: number | null, entries: ReturnType<typeof e>[], manual: object = {}, over: object = {}) =>
    targetStanding({ spec: { widget, manual: { ...(value === null ? {} : { target: { op: ">=", value } }), ...manual } }, entries, saved: null, dueDate: "2026-12-31", now, ...over })?.text ?? null;
  const dates = [e("2026-11-03", "2026-11-03"), e("2026-12-03", "2026-12-03")];
  assert.equal(at("DATE_LOG", 12, dates), "Behind target: 2 of 12.");
  assert.equal(at("DATE_LOG", 2, dates), "Target met: 2 of 2.");
  // A monthly counter starts again each month.
  assert.equal(at("COUNTER", 2, [e("2026-11-03", 9), e("2026-12-03", 2)], { cadence: "monthly", unit: "sessions" }), "Target met: 2 of 2 sessions.");
  const auto = (widget: string, target: object, value: number, text: string, week = "W50-2026") =>
    targetStanding({ spec: { widget, source: { target } }, entries: [], saved: { weeks: [{ week, value, text }], note: null }, dueDate: null, now })?.text ?? null;
  assert.equal(auto("BUILD_PASS_RATE", { op: ">=", value: 90 }, 88, "88%"), "Behind target: 88%, target 90% in W50.");
  assert.equal(auto("REVIEW_ROUNDS", { op: "<=", value: 2 }, 3, "3 comments a PR"), "Above target: 3 comments a PR, limit 2 in W50.");
  // A saved lead time doesn't say its unit, and last quarter's defect rate isn't this quarter's.
  assert.equal(auto("LEAD_TIME", { op: "<=", value: 60 }, 90, "90 min"), null);
  assert.equal(auto("DEFECT_RATE", { op: "<=", value: 5 }, 9, "9%", "W30-2026"), null);
  // Without a target of its own, the first level's number.
  assert.equal(at("SCALE", null, [e("2026-12-03", 3), e("2026-11-03", 5)], {}, { spec: { widget: "SCALE", tierScale: { direction: "higher", achieved: 4 } } }), "Behind target: 3, target 4.");
  assert.equal(at("FREE_TEXT", 12, [e("2026-12-03", "x")]), null);
  assert.equal(at("COUNTER", null, [e("2026-12-03", 2)]), null);
});

test("incidents: the downtime or the count of the target's period, against its limit", () => {
  const now = Date.parse("2026-12-25T10:00:00Z");
  const e = (d: string, value: unknown) => ({ id: d, ts: Date.parse(`${d}T12:00:00Z`), value, note: null, source: "manual" });
  const at = (unit: string, value: number, entries: ReturnType<typeof e>[]) =>
    targetStanding({ spec: { widget: "INCIDENT_LOG", manual: { unit, target: { op: "<=", value, period: "quarter" } } }, entries, saved: null, dueDate: "2026-12-31", now });
  const down = [e("2026-12-20", { severity: "P2", downtime: 200 }), e("2026-11-20", { severity: "P1", downtime: 75 }), e("2026-03-01", { severity: "P1", downtime: 999 })];
  assert.deepEqual([at("minutes", 120, down)!.verdict, at("minutes", 120, down)!.text], ["over_limit", "Over the limit: 275 minutes, limit 120."]);
  assert.equal(at("minutes", 300, down)!.text, "Within target: 275 minutes, limit 300.");
  assert.equal(at("defects", 1, down)!.text, "Over the limit: 2 defects, limit 1.");
  assert.equal(at("defects", 1, [e("2026-03-01", { severity: "P1" })]), null, "no defects and nothing delivered says nothing");
  assert.equal(at("defects", 1, [e("2026-12-01", { deliverables: 10 })])!.text, "Within target: 0 defects, limit 1.");
});
