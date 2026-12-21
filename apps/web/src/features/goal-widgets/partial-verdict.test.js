import test from "node:test";
import assert from "node:assert/strict";

import { lowerIsBetterVerdict } from "./partial-verdict.js";
import { componentScore, isUnproven } from "./widgets/scorecard-aggregate.js";

const target = { op: "<=", value: 120 };

test("whole data is scored as it is", () => {
  assert.deepEqual(lowerIsBetterVerdict({ value: 21, target }), { meets: true, score: 21, incomplete: false });
  assert.deepEqual(lowerIsBetterVerdict({ value: null, target }), { meets: null, score: null, incomplete: false });
});

test("with data missing a pass is not proven, but a miss stands", () => {
  const gaps = ["b could not be read"];
  assert.deepEqual(lowerIsBetterVerdict({ value: 21, target, gaps }), { meets: null, score: null, incomplete: true });
  assert.deepEqual(lowerIsBetterVerdict({ value: null, target, gaps }), { meets: null, score: null, incomplete: true });
  assert.deepEqual(lowerIsBetterVerdict({ value: 300, target, gaps }), { meets: false, score: 300, incomplete: false });
  // Over the goal's own limit, yet inside the lowest tier: still not proven.
  assert.deepEqual(lowerIsBetterVerdict({ value: 150, target, loosest: 240, gaps }), { meets: false, score: null, incomplete: true });
  assert.equal(lowerIsBetterVerdict({ value: 21, gaps }).score, null, "no limit to miss");
});

test("a scorecard gives no credit for an outage that is still open or data it lacks", () => {
  const part = { widget: "RESTORE_TIME", source: { target } };
  const data = (worstMinutes, open = 0, gaps = []) => ({ summary: { worstMinutes, open }, gaps });
  assert.equal(componentScore(part, data(30)), 100);
  assert.equal(componentScore(part, data(30, 1)), 0);
  assert.equal(componentScore(part, data(30, 0, ["x"])), null);
  assert.equal(isUnproven(part, data(30, 0, ["x"])), true);
  assert.equal(componentScore(part, data(240, 0, ["x"])), 50);
  assert.equal(isUnproven(part, data(30)), false);
});
