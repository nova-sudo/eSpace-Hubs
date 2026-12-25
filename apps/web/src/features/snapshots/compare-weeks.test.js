import test from "node:test";
import assert from "node:assert/strict";
import { ALL_SPEC_KINDS } from "@espace-devhub/shared/goal-specs";
import {
  captureKind,
  compareGoals,
  compareMetrics,
  comparisonPresets,
  comparisonSummary,
  goalDirection,
  metricValue,
  readingText,
  latestComparable,
  resolvePair,
  weekName,
  weeksBetween,
  weeksByYear,
} from "./compare-weeks.js";

const snap = (week, extra = {}) => ({
  week,
  capturedBy: "manual",
  merged: 0,
  reviews: 0,
  turnaround: 0,
  linkage: 0,
  rounds: 0,
  goalReadings: {},
  partial: false,
  gaps: [],
  ...extra,
});
const reading = (cumulative, extra = {}) => ({
  cadence: "weekly",
  cadenceWindow: "W01-2026",
  weekContribution: cumulative,
  cumulative,
  target: null,
  windowMet: null,
  onPace: null,
  ...extra,
});
const tree = (...ids) => ({ l1s: [{ id: "l1", title: "Objective", l2s: ids.map((id) => ({ id, title: `Goal ${id}` })) }] });
const names = { older: "week 1", newer: "week 2" };
/** Compare one goal `g` between two readings. */
function change(a, b, spec, { older = {}, newer = {}, beforeAfterFor } = {}) {
  const { rows } = compareGoals({
    older: snap("W01-2026", { goalReadings: a ? { g: a } : {}, ...older }),
    newer: snap("W02-2026", { goalReadings: b ? { g: b } : {}, ...newer }),
    goals: tree("g"),
    specs: new Map(spec ? [["g", spec]] : []),
    names,
    beforeAfterFor,
  });
  return rows[0]?.change;
}

/* ── weeks ── */

test("the default pair is the latest week against the one before", () => {
  const p = resolvePair([snap("W03-2026"), snap("W02-2026"), snap("W01-2026")]);
  assert.deepEqual([p.older.week, p.newer.week, p.from, p.to, p.same], ["W02-2026", "W03-2026", "W02-2026", "W03-2026", false]);
});

test("a pair reads older to newer whichever way it was picked, and a lost pick falls back", () => {
  const list = [snap("W03-2026"), snap("W02-2026"), snap("W01-2026")];
  const back = resolvePair(list, { from: "W03-2026", to: "W01-2026" });
  assert.deepEqual([back.older.week, back.newer.week, back.from], ["W01-2026", "W03-2026", "W03-2026"]);
  assert.equal(resolvePair(list, { from: "W40-2020", to: null }).older.week, "W02-2026");
  assert.equal(resolvePair(list, { from: "W03-2026", to: null }).same, false);
  assert.equal(resolvePair(list, { from: null, to: "W01-2026" }).same, false);
  assert.equal(resolvePair(list, { from: "W01-2026", to: "W01-2026" }).same, true);
});

test("the page opens on the latest two weeks that can be compared", () => {
  const list = ["W04-2026", "W03-2026", "W02-2026", "W01-2026"].map((w) => snap(w));
  const shares = (map) => (older, newer) => map[`${older.week}>${newer.week}`] ?? 0;
  assert.equal(latestComparable(list, shares({ "W02-2026>W03-2026": 2, "W01-2026>W02-2026": 2 })), 1);
  assert.equal(latestComparable(list, shares({ "W03-2026>W04-2026": 1, "W01-2026>W02-2026": 2 })), 2, "goals beat numbers");
  assert.equal(latestComparable(list, shares({ "W02-2026>W03-2026": 1 })), 1);
  assert.equal(latestComparable(list, () => 0), 0, "nothing to compare: the latest two");
  const p = resolvePair(list, {}, 1);
  assert.deepEqual([p.from, p.to], ["W02-2026", "W03-2026"]);
  assert.equal(resolvePair(list, { from: "W02-2026", to: "W04-2026" }, 1).to, "W04-2026", "a pick wins");
});

test("one saved week, or none, has no pair", () => {
  assert.equal(resolvePair([snap("W03-2026")]).older, null);
  assert.equal(resolvePair([snap("W03-2026")]).newer.week, "W03-2026");
  assert.equal(resolvePair([]).newer, null);
});

test("weeks are counted across New Year", () => {
  assert.equal(weeksBetween("W42-2026", "W51-2026"), 9);
  assert.equal(weeksBetween("W52-2025", "W02-2026"), 2);
  assert.equal(weekName("W07-2026"), "Week 7");
  assert.equal(weekName("W07-2026", true), "Week 7, 2026");
});

test("presets only offer weeks that exist, without repeating one", () => {
  const list = [20, 19, 16, 7, 3].map((n) => snap(`W${String(n).padStart(2, "0")}-2026`));
  assert.deepEqual(
    comparisonPresets(list).map((p) => [p.id, p.from]),
    [["last", "W19-2026"], ["month", "W16-2026"], ["quarter", "W07-2026"], ["cycle", "W03-2026"]],
  );
  assert.deepEqual(comparisonPresets(list.slice(0, 2)).map((p) => p.id), ["last"]);
  assert.equal(comparisonPresets([snap("W20-2026"), snap("W11-2026")])[0].label, "Previous snapshot");
  assert.deepEqual(comparisonPresets([snap("W20-2026")]), []);
});

test("weeks are grouped by year in reading order", () => {
  const g = weeksByYear([snap("W02-2026"), snap("W01-2026"), snap("W50-2025")]);
  assert.deepEqual(g.map((y) => [y.year, y.snapshots.map((s) => s.week)]), [[2025, ["W50-2025"]], [2026, ["W01-2026", "W02-2026"]]]);
});

/* ── source and headline numbers ── */

test("the source label and hint say what a week is missing", () => {
  assert.equal(captureKind(snap("W01-2026")).label, "Manual");
  assert.equal(captureKind(snap("W01-2026", { capturedBy: "auto" })).label, "Auto");
  const server = captureKind(snap("W01-2026", { capturedBy: "auto", partial: true, gaps: ["provider-metrics"] }));
  assert.equal(server.label, "Auto · partial");
  assert.match(server.hint, /provider data/);
  const old = captureKind(snap("W01-2026", { partial: true, gaps: ["events"] }));
  assert.equal(old.label, "Partial");
  assert.doesNotMatch(old.hint, /provider data/);
});

test("a number a week never measured is unknown, not zero", () => {
  const server = snap("W01-2026", { partial: true, gaps: ["provider-metrics"] });
  assert.equal(metricValue(server, "merged"), null);
  const old = snap("W01-2026", { merged: 3, partial: true, gaps: ["events"] });
  assert.equal(metricValue(old, "merged"), 3);
  assert.equal(metricValue(old, "reviews"), null);
  assert.equal(compareMetrics(server, snap("W02-2026", { merged: 5 }))[0].delta, null);
});

test("lower is better for turnaround and rounds", () => {
  const m = Object.fromEntries(
    compareMetrics(
      snap("W01-2026", { merged: 5, turnaround: 20, rounds: 1.1 }),
      snap("W02-2026", { merged: 3, turnaround: 14, rounds: 1.4 }),
    ).map((x) => [x.id, x]),
  );
  assert.deepEqual([m.merged.delta, m.merged.dir], [-2, -1]);
  assert.deepEqual([m.turnaround.delta, m.turnaround.dir], [-6, 1]);
  assert.deepEqual([m.rounds.delta, m.rounds.dir], [0.3, -1]);
  assert.deepEqual([m.linkage.delta, m.linkage.dir], [0, 0]);
});

/* ── goals ── */

test("direction: ladder, then target, then the kind; '=' and unknown have none", () => {
  assert.equal(goalDirection({ widget: "COUNTER", tierScale: { direction: "lower" } }, { target: { op: ">=" } }), "lower");
  assert.equal(goalDirection({ widget: "COUNTER" }, { target: { op: "<=" } }), "lower");
  assert.equal(goalDirection({ widget: "COUNTER" }, { target: { op: "=" } }), null);
  assert.equal(goalDirection({ widget: "DEFECT_RATE" }, {}), "lower");
  assert.equal(goalDirection({ widget: "INCIDENT_LOG" }, {}), null);
  assert.equal(goalDirection({ widget: "BEFORE_AFTER" }, {}, "higher"), "higher");
  assert.equal(goalDirection(undefined, {}), null);
});

test("every spec kind can be printed", () => {
  for (const widget of ALL_SPEC_KINDS) assert.match(readingText(3, { widget }), /^3/);
  assert.equal(readingText(1, { widget: "MERGED_COUNT" }), "1 merged PR");
  assert.equal(readingText(94, { widget: "LINKAGE" }), "94%");
  assert.equal(readingText(4, { widget: "SCALE" }), "4 of 5");
  assert.equal(readingText(3, { widget: "COUNTER", manual: { unit: "sessions" } }), "3 sessions");
  assert.equal(readingText(3, { widget: "LABEL_SHARE", source: { labelMode: "count" } }), "3 PRs");
});

test("a change reads in the goal's unit and says when the target was crossed", () => {
  const up = change(reading(60, { windowMet: false }), reading(75, { windowMet: true }), { widget: "FIRST_PASS_RATE" });
  assert.deepEqual([up.text, up.dir, up.share], ["+15 points, now on target", 1, 0.15]);
  const defects = change(reading(6), reading(8), { widget: "DEFECT_RATE" });
  assert.deepEqual([defects.text, defects.dir], ["+2 points", -1]);
  assert.equal(change(reading(5), reading(5), { widget: "COUNTER" }).text, "No change");
});

test("a before/after goal takes its direction from the caller", () => {
  assert.equal(change(reading(800), reading(400), { widget: "BEFORE_AFTER" }, { beforeAfterFor: () => "lower" }).dir, 1);
});

test("a running total that started over in a new window is not a fall", () => {
  const q = (n, w) => reading(n, { cadence: "quarterly", cadenceWindow: w });
  const c = change(q(30, "2026-Q1"), q(2, "2026-Q2"), { widget: "MERGED_COUNT" });
  assert.deepEqual([c.comparable, c.dir, c.text], [false, 0, "New quarter, the count started over"]);
  assert.equal(change(q(30, "2026-Q1"), q(34, "2026-Q1"), { widget: "MERGED_COUNT" }).delta, 4);
  // A rate has no running total: two quarters do compare.
  assert.equal(change(q(80, "2026-Q1"), q(90, "2026-Q2"), { widget: "ASSISTED_SHARE" }).delta, 10);
});

test("a side without a number says why", () => {
  const auto = { widget: "LINKAGE" };
  const frozen = { partial: true, gaps: ["provider-metrics"], goalReadings: { other: reading(1) } };
  assert.equal(change(null, reading(90), auto, { older: frozen }).text, "Cannot compare, week 1 was saved without provider data");
  assert.equal(change(reading(90), null, auto).text, "Cannot compare, week 2 was saved without goal readings");
  assert.equal(change(null, reading(4), { widget: "COUNTER" }, { older: { goalReadings: { other: reading(1) } } }).text, "Cannot compare, not captured in week 1");
  assert.equal(change(reading(null), reading(4), { widget: "SCALE" }).text, "Cannot compare, no reading in week 1");
  assert.equal(change(reading(5), reading(3), { widget: "LEAD_TIME" }).text, "Cannot compare, the unit was not saved");
});

test("lead time saved in minutes is compared, and a week without the unit is not", () => {
  const min = (n) => reading(n, { unit: "min" });
  const lead = { widget: "LEAD_TIME" };
  const row = change(min(125), min(95), lead);
  assert.equal(row.text, "−30 min");
  assert.equal(row.comparable, true);
  assert.equal(change(reading(2), min(95), lead).text, "Cannot compare, the unit was not saved");
});

test("the server job's entry counts are never mistaken for readings", () => {
  const logged = (n) => reading(null, { weekContribution: n });
  assert.equal(change(logged(2), reading(4), { widget: "SCALE" }).text, "Cannot compare, week 1 only counted entries");
  const both = change(logged(2), logged(3), { widget: "SCALE" });
  assert.deepEqual([both.text, both.dir], ["+1 entry logged", 0]);
});

test("goals neither week holds, and readings of removed goals, are counted", () => {
  const r = compareGoals({
    older: snap("W01-2026", { goalReadings: { a: reading(1), gone: reading(9) } }),
    newer: snap("W02-2026", { goalReadings: { a: reading(2) } }),
    goals: tree("a", "b", "c"),
    specs: new Map([["a", { widget: "COUNTER" }], ["b", { widget: "COUNTER" }]]),
    names,
  });
  assert.deepEqual([r.rows.map((x) => x.id), r.unread, r.removed], [["a"], 1, 1]);
  assert.equal(r.rows[0].parent, "Objective");
});

test("one week alone lists its readings without a change", () => {
  const r = compareGoals({ older: null, newer: snap("W02-2026", { goalReadings: { a: reading(2) } }), goals: tree("a"), specs: new Map(), names });
  assert.equal(r.rows[0].change, null);
  assert.equal(r.rows[0].b.text, "2");
});

/* ── summary ── */

test("the summary counts goals, and falls back to headline numbers", () => {
  const older = snap("W42-2026", { merged: 1 });
  const newer = snap("W51-2026", { merged: 4 });
  const metrics = compareMetrics(older, newer);
  const row = (delta, dir) => ({ change: { delta, dir } });
  const s = comparisonSummary({ older, newer, rows: [row(2, 1), row(-1, -1), row(null, 0)], metrics });
  assert.equal(s.title, "Week 42 to week 51: 1 of 3 goals improved, 1 slipped");
  assert.equal(s.detail, "9 weeks apart. 1 of 5 headline numbers improved. 1 goal could not be compared.");
  const none = comparisonSummary({ older, newer, rows: [], metrics });
  assert.equal(none.title, "Week 42 to week 51: 1 of 5 headline numbers improved");
  assert.match(none.detail, /Neither week holds goal readings/);
  assert.doesNotMatch(comparisonSummary({ older, newer, rows: [], metrics, goalsKnown: false }).detail, /goal/);
  assert.match(comparisonSummary({ older, newer: older, same: true, rows: [], metrics }).title, /two different weeks/);
  assert.match(comparisonSummary({ older: snap("W50-2025"), newer: snap("W02-2026"), rows: [], metrics }).title, /^Week 50, 2025 to week 2, 2026/);
});
