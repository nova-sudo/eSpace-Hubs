import test from "node:test";
import assert from "node:assert/strict";
import { isLastKnown } from "./last-known.js";

test("only a value fetched before this page loaded is last-known", () => {
  assert.equal(isLastKnown(999, 1000), true);
  assert.equal(isLastKnown(1000, 1000), false);
  assert.equal(isLastKnown(null, 1000), false);
  assert.equal(isLastKnown(undefined, 1000), false);
  assert.equal(isLastKnown(Date.now() - 86_400_000), true);
  assert.equal(isLastKnown(Date.now() + 1), false);
});
