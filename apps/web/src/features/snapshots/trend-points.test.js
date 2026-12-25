import assert from "node:assert/strict";
import test from "node:test";
import { trendGeometry } from "./trend-geometry.js";
import { emptyTrend, trendPoints } from "./trend-points.js";

const spec = { widget: "FIRST_PASS_RATE" };
const snap = (week, value, over = {}) => ({
  week,
  goalReadings: { g: { cadence: "weekly", cadenceWindow: week, cumulative: value, target: null, windowMet: null, onPace: null, ...over } },
});
const ends = ({ points }) => [points[0].week, points.at(-1).week];

test("the last eight saved weeks, or the eight around a marked older one", () => {
  const weeks = Array.from({ length: 20 }, (_, i) => snap(`W${45 - i}-2026`, 80)); // W45 … W26
  assert.deepEqual(ends(trendPoints({ snapshots: weeks, goalId: "g", spec })), ["W38-2026", "W45-2026"]);
  const old = trendPoints({ snapshots: weeks, goalId: "g", spec, markWeek: "W30-2026" });
  assert.equal(old.points.length, 8);
  assert.equal(old.points.find((p) => p.marked).week, "W30-2026");
  assert.deepEqual(ends(trendPoints({ snapshots: weeks, goalId: "g", spec, markWeek: "W40-2026" })), ["W38-2026", "W45-2026"]);
});

test("a week without a number or never saved is a gap, never zero", () => {
  const { points } = trendPoints({ snapshots: [snap("W45-2026", 81), snap("W44-2026", null), snap("W43-2026", 88), snap("W41-2026", 86)], goalId: "g", spec });
  assert.deepEqual(points.map((p) => [p.x, p.value, p.joins]), [[0, 86, false], [2, 88, false], [3, null, false], [4, 81, false]]);
});

test("a running total that starts over breaks the line", () => {
  const q = (week, value, w) => snap(week, value, { cadence: "quarterly", cadenceWindow: w });
  const { points } = trendPoints({ snapshots: [q("W41-2026", 2, "2026-Q4"), q("W40-2026", 30, "2026-Q3")], goalId: "g", spec: { widget: "MERGED_COUNT" } });
  assert.deepEqual([points[1].joins, points[1].restart], [false, "quarter"]);
});

test("one reading is counted, not drawn", () => {
  assert.equal(trendPoints({ snapshots: [snap("W45-2026", 81)], goalId: "g", spec }).readings, 1);
});

test("the target is the newest one saved, and numbers carry the goal's unit", () => {
  const at = (week, value, target) => snap(week, value, { target: { op: ">=", value: target } });
  const r = trendPoints({ snapshots: [snap("W45-2026", 81), at("W44-2026", 88, 85), at("W43-2026", 86, 80)], goalId: "g", spec });
  assert.deepEqual([r.target, r.points[2].text], [{ op: ">=", value: 85 }, "81%"]);
});

test("a failed load is not an empty history", async () => {
  const { trendState } = await import("./trend-points.js");
  const ready = { fetched: true, othersReady: true, error: null, saved: 0 };
  assert.equal(trendState(ready), "ready");
  assert.equal(trendState({ ...ready, error: new Error("x") }), "failed");
  assert.equal(trendState({ ...ready, error: new Error("x"), saved: 3 }), "ready");
  assert.equal(trendState({ ...ready, fetched: false }), "loading");
  assert.equal(trendState({ ...ready, othersReady: false }), "loading");
});

const buildSpec = { widget: "BUILD_PASS_RATE" };
const TARGET = { op: ">=", value: 90 };
/** The weeks of the critique: a fall in W47, no number in W49, 88% just under the target. */
const drawn = (width, values = [92, 94, 93, 81, 84, null, 88, 90], over = {}) => {
  const snapshots = values.map((v, i) => snap(`W${44 + i}-2026`, v, { target: TARGET })).reverse();
  const trend = trendPoints({ snapshots, goalId: "g", spec: buildSpec, markWeek: "W47-2026", ...over });
  return trendGeometry({ ...trend, targetText: "90%", width });
};
const WIDTHS = [318, 490, 646, 928];

test("every week fits the width there is, so none is cut off", () => {
  for (const width of WIDTHS) {
    const g = drawn(width);
    assert.equal(g.dots.length, 7);
    for (const d of g.dots) assert.ok(d.x - d.half >= 0 && d.x + d.half <= width, `${d.text} at ${width}`);
    assert.ok(g.weeks.every((w) => w.shown));
  }
});

test("the target is named at the end of its own line, inside the card", () => {
  for (const width of WIDTHS) {
    const { target } = drawn(width);
    assert.ok(target.labelX > target.x2 && target.labelX + target.labelWidth <= width);
    assert.equal(target.lines.join(" "), "Target 90%");
  }
  assert.equal(drawn(318).target.lines.length, 2);
  assert.equal(drawn(646).target.lines.length, 1);
});

test("no value is written across the target line or into the fall beside it", () => {
  for (const width of WIDTHS) {
    const g = drawn(width);
    for (const d of g.dots) assert.ok(d.labelY < g.target.y - 2 || d.labelY - 11 > g.target.y, `${d.text} at ${width}`);
    const under = g.dots.filter((d) => d.labelY > d.y).map((d) => d.text);
    assert.deepEqual(under, ["81%", "88%"]);
  }
});

test("a week without a number is shaded and named; weeks beside each other share one shade", () => {
  const { gaps } = drawn(646);
  assert.equal(gaps.length, 1);
  assert.equal(gaps[0].named, true);
  const two = drawn(646, [92, 94, null, null, 84, 85, 88, 90]).gaps;
  assert.equal(two.length, 1);
  assert.ok(two[0].w > gaps[0].w);
});

test("the shade's name keeps clear of the numbers beside it and of the target's line", () => {
  for (const values of [[92, 94, 93, 81, 84, null, 88, 90], [92, 84, 81, 82, 94, null, 93, 90], [92, 94, 93, 95, 94, null, 94, 81]]) {
    const g = drawn(318, values, { markWeek: null });
    const [top, bottom] = [g.gaps[0].nameY[0] - 11, g.gaps[0].nameY[1] + 2];
    const clear = (a, b) => b <= top || a >= bottom;
    const beside = g.dots.filter((d) => Math.abs(d.x - g.gaps[0].middle) < 40);
    assert.equal(beside.length, 2);
    for (const d of beside) assert.ok(clear(d.labelY - 11, d.labelY + 2), `${d.text} in ${values}`);
    assert.ok(clear(g.target.y, g.target.y));
  }
});

test("a first or last week without a number is shaded as well, inside the card and off the target's name", () => {
  for (const width of WIDTHS) {
    const g = drawn(width, [null, 94, 93, 81, 84, 85, 88, null]);
    assert.equal(g.gaps.length, 2);
    assert.ok(g.gaps[0].x >= 0 && g.gaps[0].middle >= 20);
    assert.ok(g.gaps[1].middle + 20 <= g.target.labelX && g.gaps[1].x + g.gaps[1].w <= g.target.labelX);
  }
});

test("a week nobody saved is shaded too", () => {
  const snapshots = [snap("W45-2026", 81), snap("W43-2026", 88)];
  const g = trendGeometry({ ...trendPoints({ snapshots, goalId: "g", spec }), targetText: null, width: 400 });
  assert.equal(g.gaps.length, 1);
  assert.equal(g.target, null);
});

test("weeks too close together keep the first, the marked and the last, and say what the shade means", () => {
  const snapshots = [51, 45, 44, 40, 30, 29, 20, 10].map((w, i) => snap(`W${w}-2026`, 80 + i, { target: TARGET }));
  const g = trendGeometry({ ...trendPoints({ snapshots, goalId: "g", spec, markWeek: "W30-2026" }), targetText: "90%", width: 318 });
  const shown = g.weeks.filter((w) => w.shown);
  assert.deepEqual([shown[0].text, shown.at(-1).text], ["W10", "W51"]);
  assert.ok(shown.some((w) => w.marked));
  shown.slice(1).forEach((w, i) => assert.ok(w.x - shown[i].x >= 28));
  assert.equal(g.explainShade, true);
});

test("a long unit is left to the target's name, not repeated at every point", () => {
  const values = [8, 9, 12, 14].map((v, i) => snap(`W${44 + i}-2026`, v, { target: { op: ">=", value: 10 } })).reverse();
  const trend = trendPoints({ snapshots: values, goalId: "g", spec: { widget: "MERGED_COUNT" } });
  const g = trendGeometry({ ...trend, targetText: "10 merged PRs", width: 318 });
  assert.deepEqual(g.dots.map((d) => d.text), ["8", "9", "12", "14"]);
  assert.ok(g.target.labelX + g.target.labelWidth <= 318);
});

test("a trend with nothing to draw says why and what to do next", () => {
  const empty = (snapshots) => emptyTrend(trendPoints({ snapshots, goalId: "g", spec: buildSpec }), snapshots.length);
  assert.deepEqual(empty([]), { text: "A trend needs two saved weeks.", next: "snapshots" });
  const none = Array.from({ length: 8 }, (_, i) => snap(`W${51 - i}-2026`, null));
  assert.deepEqual(empty(none), { text: "None of your 8 saved weeks has a number for this goal. Check what it is measured from.", next: "goal" });
  assert.match(empty([...none, snap("W43-2026", 90)]).text, /^None of your last 8 saved weeks/);
  assert.match(empty([none[0]]).text, /^Your one saved week has no number/);
  assert.deepEqual(empty([snap("W51-2026", 90), none[1]]), { text: "One reading so far: 90% in W51. The next one starts the trend.", next: "snapshots" });
  assert.equal(empty([snap("W51-2026", 90), snap("W50-2026", 88)]), null);
});
