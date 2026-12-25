import test from "node:test";
import assert from "node:assert/strict";
import { objectiveCards } from "./map-rows.js";

const g = (id, status, extra) => ({ goal: { id }, status: { status }, ...extra });
const row = (...l2s) => ({ l1: { id: "o" }, l2s });
const ids = (r, open = false) => objectiveCards(r, () => open).map((c) => c.id);

test("goals that need the person come first, and the tree's order holds between equals", () => {
  assert.deepEqual(
    ids(row(g("pace", "on-pace"), g("setup", "needs-setup"), g("auto", "auto"), g("late1", "behind"), g("late2", "behind"), g("good", "exceeding"))),
    ["late1", "late2", "setup", "pace", "good", "auto"],
  );
  assert.deepEqual(ids(row(g("late", "behind"), g("broken", "unclassified", { invalidSpec: true }))), ["broken", "late"]);
});

test("between two goals logged in full, the one off its target comes first", () => {
  const over = { goal: { id: "over" }, status: { status: "on-pace", target: { tone: "peach" } } };
  assert.deepEqual(ids(row(g("fine", "on-pace"), over, g("setup", "needs-setup"))), ["setup", "over", "fine"]);
});

test("two auto-tracked goals or more share one card, which opens", () => {
  const r = row(g("a", "auto"), g("b", "auto"), g("c", "on-pace"));
  assert.deepEqual(ids(r), ["c", "auto:o"]);
  assert.deepEqual(ids(r, true), ["c", "auto:o", "a", "b"]);
  const fold = objectiveCards(r, () => false)[1];
  assert.equal(fold.items.length, 2);
  assert.equal(fold.open, false);
});

test("one auto-tracked goal, or one graded Not achieved, keeps its own card", () => {
  assert.deepEqual(ids(row(g("a", "auto"), g("b", "behind"))), ["b", "a"]);
  assert.deepEqual(ids(row(g("a", "auto"), g("b", "auto"), g("c", "behind"))), ["c", "auto:o"]);
});

test("an objective without goals has no cards", () => {
  assert.deepEqual(ids(row()), []);
});
