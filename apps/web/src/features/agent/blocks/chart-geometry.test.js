import assert from "node:assert/strict";
import { test } from "node:test";
import { chartGeometry } from "./chart-geometry.js";

const of = (...values) => values.map((value, i) => ({ label: `W${i}`, value }));

test("a line breaks where nothing was saved, and a point alone is marked", () => {
  const g = chartGeometry({ form: "line", points: of(1, 4, null, 2, null, 3, 0) });
  assert.equal(g.line.match(/M/g).length, 2);
  assert.deepEqual(g.alone, [false, false, false, true, false, false, false]);
  assert.equal(g.heights[2], null);
});

test("only a line may start above zero", () => {
  const points = of(95, 90, 84);
  assert.equal(chartGeometry({ form: "line", points }).floor, 80);
  for (const form of ["area", "columns", "rows", undefined]) assert.equal(chartGeometry({ form, points }).floor, 0);
  assert.equal(chartGeometry({ form: "line", points: of(1, 5) }).floor, 0, "close enough to zero to show it");
  assert.equal(chartGeometry({ form: "line", points: of(4, 4) }).floor, 0, "a level line has nothing to zoom into");
});

test("the target and every point fit in the plot", () => {
  for (const form of ["line", "area", "columns", "rows"]) {
    const g = chartGeometry({ form, points: of(3, 5, 4), target: { value: 8 } });
    assert.equal(g.target, 100);
    assert.ok(g.heights.every((h) => h >= 0 && h <= 100));
  }
});

test("nothing but zeros stays on the ground", () => {
  assert.deepEqual(chartGeometry({ points: of(0, 0) }).heights, [0, 0]);
});
