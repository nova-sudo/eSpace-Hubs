import assert from "node:assert/strict";
import test from "node:test";
import type { GoalPeriod, PeriodState } from "../manager/goal-health.js";
import type { SnapshotView } from "./data.js";
import { dayDiff, latestReading, periodCounts, periodWord, runsOf, visiblePeriods } from "./timeline.js";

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

test("units follow the tracker, and an unknown one shows nothing", () => {
  const text = (s: ReturnType<typeof source>, v: number) => latestReading("g1", s, [snap("W02-2026", v)], noPacket)?.text ?? null;
  assert.equal(text(source("LABEL_SHARE", "count"), 12), "12 PRs");
  assert.equal(text(source("TURNAROUND"), 19.54), "19.5 h");
  assert.equal(text(source("RESTORE_TIME"), 45), "45 min");
  assert.equal(text(source("DEFECT_RATE"), 0), "0%");
  assert.equal(text(source("REVIEW_ROUNDS"), 2.1), "2.1 comments a PR");
  assert.equal(text(source("LEAD_TIME"), 5), null);
  assert.equal(latestReading("g1", null, [snap("W02-2026", 5)], noPacket), null);
});

test("a newer review packet's reading wins, an older one doesn't", () => {
  const at = (asOf: string) => latestReading("g1", source("FIRST_PASS_RATE"), [snap("W02-2026", 92)], { reading: "95%", asOf });
  assert.deepEqual(at("2026-01-20T08:00:00.000Z"), { text: "95%", asOf: "2026-01-20" });
  assert.deepEqual(at("2026-01-10T08:00:00.000Z"), { text: "92%", asOf: "W02" });
});
