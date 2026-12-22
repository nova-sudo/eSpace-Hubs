import assert from "node:assert/strict";
import test from "node:test";
import { focusAfterTick, groupActions, weekEnd, withTicks } from "./plan-checklist.js";

const TODAY = "2026-12-22"; // a Tuesday
const act = (id, due, done = false) => ({ id, title: `Do ${id}`, due, done });
const goal = (goalId, ...actions) => ({ goalId, title: `Goal ${goalId}`, tier: "achieved", actions });
const shape = (goals, today = TODAY) => groupActions(goals, today).map((g) => [g.key, g.actions.map((a) => a.id)]);

test("the week ends on Saturday", () => {
  assert.equal(weekEnd("2026-12-22"), "2026-12-26");
  assert.equal(weekEnd("2026-12-26"), "2026-12-26");
  assert.equal(weekEnd("2026-12-27"), "2027-01-02");
});

test("actions are grouped across goals, soonest first", () => {
  assert.deepEqual(shape([
    goal("a", act("later", "2027-01-05"), act("late2", "2026-12-20"), act("none", null), act("done", "2026-12-01", true)),
    goal("b", act("late1", "2026-12-02"), act("week2", "2026-12-26"), act("week1", "2026-12-23"), act("next", "2026-12-27")),
  ]), [["late", ["late1", "late2"]], ["week", ["week1", "week2"]], ["later", ["next", "later"]], ["none", ["none"]], ["done", ["done"]]]);
});

test("due today is this week, not late", () => {
  assert.deepEqual(shape([goal("a", act("x", TODAY))]), [["week", ["x"]]]);
});

test("groups with nothing in them are left out", () => {
  assert.deepEqual(shape([goal("a", act("x", null, true))]), [["done", ["x"]]]);
});

test("each action carries its goal and tier", () => {
  const [group] = groupActions([goal("a", act("x", null))], TODAY);
  assert.equal(group.actions[0].goal, "Goal a");
  assert.equal(group.actions[0].tier, "achieved");
});

test("the same day keeps the plan's order", () => {
  assert.deepEqual(shape([goal("a", act("b", "2026-12-23"), act("a", "2026-12-23"))]), [["week", ["b", "a"]]]);
});

test("a tick shows at once, and unticking returns the action to its group", () => {
  const goals = [goal("a", act("x", "2026-12-01"), act("y", null, true))];
  assert.deepEqual(shape(withTicks(goals, { x: true })), [["done", ["x", "y"]]]);
  assert.deepEqual(shape(withTicks(goals, { y: false })), [["late", ["x"]], ["none", ["y"]]]);
  assert.equal(withTicks(goals, {}), goals);
  assert.equal(goals[0].actions[0].done, false);
});

test("after a tick, focus goes to the next row, then the one before, then nowhere", () => {
  assert.equal(focusAfterTick(["a", "b", "c"], "b"), "c");
  assert.equal(focusAfterTick(["a", "b", "c"], "c"), "b");
  assert.equal(focusAfterTick(["a"], "a"), null);
});
