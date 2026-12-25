import test from "node:test";
import assert from "node:assert/strict";
import { ANALYSIS } from "./ai/analysis-events.js";
import { foldEvents, secondsSince } from "./analysis-fold.js";

const at = (type, payload) => ({ type, payload });

test("the clock counts from the browser's start, not the server's later one", () => {
  const { startedAt, summary } = foldEvents([
    at(ANALYSIS.START, { totalGoals: 2, startedAt: 1_000 }),
    at(ANALYSIS.START, { totalGoals: 2, startedAt: 9_000 }),
  ]);
  assert.equal(startedAt, 1_000);
  assert.equal(summary.totalGoals, 2);
  assert.equal(secondsSince(startedAt, 6_900), 5);
  assert.equal(secondsSince(null, 6_900), 0);
});

test("a goal is read, then set up or failed; one left from before the run isn't counted", () => {
  const { goalBlocks, summary } = foldEvents([
    at(ANALYSIS.GOAL_STARTED, { goalId: "old", title: "Old", waiting: true }),
    at(ANALYSIS.GOAL_STARTED, { goalId: "a", title: "A" }),
    at(ANALYSIS.GOAL_REASONING, { goalId: "a", chunk: "Be" }),
    at(ANALYSIS.GOAL_REASONING, { goalId: "a", chunk: "cause" }),
    at(ANALYSIS.GOAL_CLASSIFIED, { goalId: "a", spec: { widget: "COUNTER" } }),
    at(ANALYSIS.GOAL_STARTED, { goalId: "b", title: "B" }),
    at(ANALYSIS.GOAL_FAILED, { goalId: "b", error: "no" }),
  ]);
  assert.deepEqual(goalBlocks.map((b) => [b.goalId, b.state]), [["a", "classified"], ["b", "failed"]]);
  assert.equal(goalBlocks[0].reasoning, "Because");
  assert.deepEqual([summary.classified, summary.failed], [1, 1]);
});
