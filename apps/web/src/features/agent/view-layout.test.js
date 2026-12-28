import assert from "node:assert/strict";
import test from "node:test";
import { isWide } from "../../lib/arrangement.js";
import { isLaidOut, spans } from "./view-layout.js";

const b = (type, width) => ({ type, width });

test("rows are always full, whatever widths were asked for", () => {
  assert.deepEqual(spans([b("goal_weights", "two_thirds"), b("callout", "third")]), [4, 2]);
  assert.deepEqual(spans([b("facts", "third"), b("chart", "third"), b("list", "third")]), [2, 2, 2]);
  assert.deepEqual(spans([b("facts", "third"), b("chart", "third"), b("table")]), [3, 3, 6]);
  assert.deepEqual(spans([b("facts", "third"), b("chart", "half")]), [2, 4]);
  assert.deepEqual(spans([b("facts", "half")]), [6]);
});

test("a dense part never gets less than two thirds", () => {
  assert.deepEqual(spans([b("goal_board", "third"), b("callout", "third")]), [4, 2]);
  assert.deepEqual(spans([b("goal_year", "half"), b("board", "half")]), [6, 6]);
});

test("a plain view stays one card, a laid-out one takes the page's width", () => {
  const piece = (...blocks) => ({ key: "k", part: { kind: "view", content: { blocks } } });
  assert.equal(isLaidOut([b("facts"), b("list", "full")]), false);
  assert.equal(isLaidOut([b("facts", "half"), b("list", "half")]), true);
  assert.equal(isWide(piece(b("facts"))), false);
  assert.equal(isWide(piece(b("goal_year"))), true);
  assert.equal(isWide({ key: "plan:1" }), false);
});
