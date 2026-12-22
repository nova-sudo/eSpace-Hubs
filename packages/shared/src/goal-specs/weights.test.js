import test from "node:test";
import assert from "node:assert/strict";

import { goalWeightsOff, sumWeights, weighsWholePlan } from "./weights.js";

const plan = (...groups) => groups.map((ws) => ({ l2s: ws.map((weightage) => ({ weightage })) }));
const off = (l1s) => l1s.map((l1) => goalWeightsOff(l1, l1s));

test("goals that share out each objective's 100% are fine", () => {
  assert.deepEqual(off(plan([50, 50], [100], [33.3, 33.3, 33.4])), [null, null, null]);
});

test("goals that share out the whole plan's 100% are fine", () => {
  const l1s = plan([20], [20, 20], [10], [30]);
  assert.equal(weighsWholePlan(l1s), true);
  assert.deepEqual(off(l1s), [null, null, null, null]);
});

test("neither way names the objectives that are off, and unweighted ones never are", () => {
  assert.deepEqual(off(plan([50, 30], [100], [0, 0], [])), [80, null, null, null]);
  assert.equal(sumWeights(null), 0);
});
