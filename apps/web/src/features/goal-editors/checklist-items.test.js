import test from "node:test";
import assert from "node:assert/strict";
import { restoreItem } from "./checklist-items.js";

const a = { id: "a" };
const b = { id: "b", done: true, evidence: "link" };
const c = { id: "c" };

test("an undone item keeps its place, tick and evidence", () => {
  assert.deepEqual(restoreItem([a, c], b, 1), [a, b, c]);
});

test("the list may have changed since", () => {
  assert.deepEqual(restoreItem([], b, 1), [b]);
  assert.deepEqual(restoreItem([a, b], b, 0), [a, b]);
});
