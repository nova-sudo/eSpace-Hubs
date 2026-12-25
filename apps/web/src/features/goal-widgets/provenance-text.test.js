import test from "node:test";
import assert from "node:assert/strict";
import { isPartial, provenanceParts, readsNothing } from "./provenance-text.js";

test("nothing connected and nothing read: not 'loading', not '0 builds'", () => {
  assert.equal(readsNothing({ sample: null }, { connected: false }), true);
  assert.equal(readsNothing({ sample: 0 }, { connected: false }), true);
  assert.equal(readsNothing({ sample: null }, { connected: true }), false);
});

test("a last-known number survives a disconnect", () => {
  assert.equal(readsNothing({ sample: 12 }, { connected: false }), false);
});

test("the sample, its window and its age", () => {
  assert.deepEqual(
    provenanceParts({ sample: 1, unit: "builds", window: "last 30d" }, { updated: "5 min ago" }),
    ["1 build", "last 30d", "updated 5 min ago"],
  );
  assert.deepEqual(provenanceParts({ sample: null, window: "YTD" }), ["loading", "YTD"]);
  assert.deepEqual(provenanceParts({ sample: null, window: "YTD", error: true }), [
    "no data",
    "YTD",
    "last refresh failed",
  ]);
});

test("partial only when rows are missing", () => {
  assert.equal(isPartial({ truncated: true }), true);
  assert.equal(isPartial({ truncated: true, complete: true }), false);
  assert.equal(isPartial(null), false);
});
