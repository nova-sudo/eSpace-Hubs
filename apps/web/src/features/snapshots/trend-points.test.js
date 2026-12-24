import assert from "node:assert/strict";
import test from "node:test";
import { trendPoints } from "./trend-points.js";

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
