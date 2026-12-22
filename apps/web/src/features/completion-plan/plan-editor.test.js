import assert from "node:assert/strict";
import test from "node:test";
import {
  addAction, applyDraft, dayOf, editorGoals, goalsToDraft, isLate, planPayload, removeAction, startChoices, targetRows, titleError, updateAction,
} from "./plan-editor.js";

const action = (id, over = {}) => ({ id, title: `Do ${id}`, due: "2026-12-30", done: false, ...over });
const planned = { goalId: "a", title: "A", tier: "achieved", actions: [action("x1", { done: true }), action("x2")] };
const candidate = (goalId, ...tiers) => ({ goalId, title: goalId.toUpperCase(), current: "achieved", dueDate: null, targets: tiers.map((tier) => ({ tier, criterion: `Takes ${tier}` })) });

test("every goal that can aim higher is a row, with what each tier takes", () => {
  const rows = targetRows({ goals: [], candidates: [candidate("b", "over_achieved", "role_model")] });
  assert.deepEqual(rows, [{ goalId: "b", title: "B", current: "achieved", options: [
    { tier: "over_achieved", criterion: "Takes over_achieved" }, { tier: "role_model", criterion: "Takes role_model" }] }]);
});

test("a planned goal keeps its tier as a choice after reaching it", () => {
  const rows = targetRows({ goals: [planned], candidates: [candidate("a", "over_achieved")] });
  assert.deepEqual(rows[0].options.map((o) => o.tier), ["achieved", "over_achieved"]);
});

test("a planned goal with nothing left above it is still a row", () => {
  const rows = targetRows({ goals: [planned], candidates: [candidate("b", "role_model")] });
  assert.deepEqual(rows.map((r) => [r.goalId, r.options.map((o) => o.tier)]), [["a", ["achieved"]], ["b", ["role_model"]]]);
});

test("choices start from the plan, and everything else is left out", () => {
  assert.deepEqual(startChoices([planned]), { a: "achieved" });
  assert.deepEqual(startChoices([]), {});
});

test("only goals with a new tier are drafted", () => {
  const goals = editorGoals([planned]);
  assert.deepEqual(goalsToDraft({ a: "achieved", b: "role_model", c: null }, goals), [{ goalId: "b", tier: "role_model" }]);
  assert.deepEqual(goalsToDraft({ a: "over_achieved" }, goals), [{ goalId: "a", tier: "over_achieved" }]);
});

test("redrafting keeps what was typed on goals whose tier is unchanged", () => {
  const goals = updateAction(editorGoals([planned]), "a", "x2", { title: "My words" });
  const drafted = [{ goalId: "b", title: "B", tier: "role_model", actions: [action("n1")] }];
  const next = applyDraft({ a: "achieved", b: "role_model" }, goals, drafted);
  assert.deepEqual(next.map((g) => g.goalId), ["a", "b"]);
  assert.equal(next[0].actions[1].title, "My words");
  assert.equal(next[0].actions[0].done, true);
});

test("a goal left out is dropped, and a changed tier takes the new actions", () => {
  const goals = editorGoals([planned, { ...planned, goalId: "b", title: "B" }]);
  const next = applyDraft({ a: null, b: "role_model" }, goals, [{ goalId: "b", title: "B", tier: "role_model", actions: [action("n1")] }]);
  assert.deepEqual(next.map((g) => [g.goalId, g.tier, g.actions.length]), [["b", "role_model", 1]]);
});

test("actions can be added up to 20 a goal, changed and removed", () => {
  let goals = editorGoals([planned]);
  goals = addAction(goals, "a", "new-1");
  assert.deepEqual(goals[0].actions[2], { key: "new-1", title: "", due: "", done: false });
  goals = updateAction(goals, "a", "new-1", { title: "Third", due: "2026-12-31" });
  assert.equal(goals[0].actions[2].title, "Third");
  goals = removeAction(goals, "a", "x1");
  assert.deepEqual(goals[0].actions.map((a) => a.key), ["x2", "new-1"]);
  for (let i = 0; i < 30; i += 1) goals = addAction(goals, "a", `more-${i}`);
  assert.equal(goals[0].actions.length, 20);
});

test("a title can't be blank or over 300 characters", () => {
  assert.match(titleError("   "), /what needs doing/);
  assert.match(titleError("x".repeat(301)), /300/);
  assert.equal(titleError(` ${"x".repeat(300)} `), null);
});

test("late means before today, never for a done or undated action", () => {
  assert.equal(isLate({ due: "2026-12-21", done: false }, "2026-12-22"), true);
  assert.equal(isLate({ due: "2026-12-22", done: false }, "2026-12-22"), false);
  assert.equal(isLate({ due: "2026-12-21", done: true }, "2026-12-22"), false);
  assert.equal(isLate({ due: "", done: false }, "2026-12-22"), false);
});

test("today is the user's own day", () => {
  assert.equal(dayOf(new Date(2026, 11, 3, 0, 30)), "2026-12-03");
});

test("a save sends ids and trimmed titles, and never ticks", () => {
  let goals = addAction(editorGoals([planned]), "a", "new-1");
  goals = updateAction(goals, "a", "new-1", { title: "  Third " });
  assert.deepEqual(planPayload(goals), [{ goalId: "a", tier: "achieved", actions: [
    { id: "x1", title: "Do x1", due: "2026-12-30" }, { id: "x2", title: "Do x2", due: "2026-12-30" }, { title: "Third", due: null }] }]);
});

test("a goal with no actions left is not sent", () => {
  const goals = removeAction(removeAction(editorGoals([planned]), "a", "x1"), "a", "x2");
  assert.deepEqual(planPayload(goals), []);
});
