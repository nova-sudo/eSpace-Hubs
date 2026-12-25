import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { ANALYSIS } from "./ai/analysis-events.js";
import { PROPOSALS_KEY, clearProposals, readProposals, writeProposals } from "./proposals-cache.js";

const kept = new Map();
globalThis.window = {
  localStorage: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) },
};

const spec = (goalId) => ({ goalId, widget: "COUNTER", kind: "manual" });
const started = (goalId) => ({ type: ANALYSIS.GOAL_STARTED, payload: { goalId, title: `Goal ${goalId}` } });

beforeEach(() => kept.clear());

test("waiting proposals and their titles come back for the same person", () => {
  writeProposals("u1", { pendingSpecs: { a: spec("a") }, events: [started("a"), started("b"), { type: ANALYSIS.GOAL_REASONING, payload: { goalId: "a", chunk: "…" } }] });
  assert.deepEqual(readProposals("u1"), { pendingSpecs: { a: spec("a") }, events: [started("a")] });
});

test("somebody else's proposals are never read, and are removed", () => {
  writeProposals("u1", { pendingSpecs: { a: spec("a") }, events: [] });
  assert.equal(readProposals("u2"), null);
  assert.equal(kept.has(PROPOSALS_KEY), false);
});

test("nothing left to review leaves nothing behind", () => {
  writeProposals("u1", { pendingSpecs: { a: spec("a") }, events: [] });
  writeProposals("u1", { pendingSpecs: {}, events: [] });
  assert.equal(kept.size, 0);
  clearProposals();
  assert.equal(readProposals("u1"), null);
});

test("a damaged entry reads as none", () => {
  kept.set(PROPOSALS_KEY, "{oops");
  assert.equal(readProposals("u1"), null);
  kept.set(PROPOSALS_KEY, JSON.stringify({ userId: "u1", pendingSpecs: { a: { goalId: "b", widget: "COUNTER" }, c: null } }));
  assert.equal(readProposals("u1"), null);
});

test("without a signed-in person nothing is kept", () => {
  writeProposals(null, { pendingSpecs: { a: spec("a") }, events: [] });
  assert.equal(kept.size, 0);
});
