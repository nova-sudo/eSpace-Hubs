import test from "node:test";
import assert from "node:assert/strict";
import { MAX_GOALS, goalCommands } from "./goal-commands.js";

const goals = [
  { id: "a", code: "L2-01", title: "Reduce incidents", objective: "Stability", byHand: true },
  { id: "b", code: "L2-02", title: "Merged count", objective: "Delivery", byHand: false },
  { id: "c", code: "L2-010", title: "Keep an incident log", objective: "Stability", byHand: false },
];
const ids = (query, list = goals) => goalCommands({ goals: list, query, open: () => {} }).map((c) => c.id);

test("goals are found by title and by code, and only when something is typed", () => {
  assert.deepEqual(ids(""), []);
  assert.deepEqual(ids("  "), []);
  assert.deepEqual(ids("merged"), ["goal:b"]);
  assert.deepEqual(ids("l2-02"), ["goal:b"]);
  assert.deepEqual(ids("l2-01"), ["goal:a", "goal:c", "log:a"], "the exact code comes first");
});

test("only goals logged by hand can be logged", () => {
  assert.deepEqual(ids("reduce"), ["goal:a", "log:a"]);
  assert.deepEqual(ids("log reduce"), ["log:a"]);
  assert.deepEqual(ids("log merged"), []);
  assert.deepEqual(ids("log"), ["log:a", "goal:c"], "a goal with the word in its title is still found");
});

test("running one opens the goal, and says when it is to log", () => {
  const calls = [];
  goalCommands({ goals, query: "reduce", open: (...a) => calls.push(a) }).forEach((c) => c.run());
  assert.deepEqual(calls, [["a"], ["a", { log: true }]]);
});

test("a common word doesn't fill the list", () => {
  const many = Array.from({ length: 30 }, (_, i) => ({ id: `${i}`, title: "Goal", byHand: false }));
  assert.equal(ids("goal", many).length, MAX_GOALS);
});
