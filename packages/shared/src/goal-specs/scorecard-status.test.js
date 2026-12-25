import test from "node:test";
import assert from "node:assert/strict";
import { scorecardMeasured, scorecardParts, scorecardStatus } from "./scorecard-status.js";

const NOW = Date.UTC(2026, 11, 25, 12);
const at = (iso, value) => ({ ts: Date.parse(`${iso}T12:00:00Z`), value });
const spec = {
  widget: "SCORECARD",
  kind: "hybrid",
  createdAt: "2026-12-02T00:00:00Z",
  scorecard: { components: [
    { label: "First-pass rate", widget: "FIRST_PASS_RATE", kind: "auto" },
    { label: "Bugs fixed", widget: "COUNTER", kind: "manual", manual: { cadence: "monthly" } },
    { label: "Self-rating", widget: "SCALE", kind: "manual", manual: { cadence: "monthly" } },
  ] },
};
const of = (byId, s = spec, extra) => scorecardStatus(scorecardParts(s, "g", { readEntries: (id) => byId[id], now: NOW }), extra);

test("the status is its parts', not the empty goal's", () => {
  const s = of({ "g::sc1": [at("2026-12-05", 4)], "g::sc2": [at("2026-12-21", 4)] });
  assert.equal(s.status, "on-pace");
  assert.deepEqual(s.logged, { done: 2, due: 2, owed: 0 });
  assert.equal(s.pct, 100);
});

test("one empty part is named; all empty is not logged", () => {
  const one = of({ "g::sc1": [at("2026-12-05", 4)] });
  assert.equal(one.status, "on-pace");
  assert.equal(one.reason, "Self-rating has nothing logged yet");
  assert.equal(of({}).status, "not-logged");
  assert.equal(of({}).pct, null);
});

test("a part that missed a period makes the card behind, by name", () => {
  const s = of({ "g::sc1": [at("2026-12-05", 4)] }, { ...spec, createdAt: "2026-10-02T00:00:00Z" });
  assert.equal(s.status, "behind");
  assert.match(s.reason, /^Bugs fixed: Gone quiet · 2 months|^Bugs fixed: 2 months missed/);
});

test("a card of automatic parts has nothing to log", () => {
  const s = of({}, { ...spec, scorecard: { components: spec.scorecard.components.slice(0, 1) } });
  assert.equal(s.status, "auto");
  assert.equal(s.pct, null);
});

test("a grade counts here as everywhere", () => {
  assert.equal(of({ "g::sc1": [at("2026-12-05", 4)] }, spec, { tier: "role_model" }).status, "exceeding");
  assert.equal(of({ "g::sc1": [at("2026-12-05", 4)] }, spec, { tier: "not_achieved" }).reason, "Graded Not achieved");
});

test("how it is measured names both halves", () => {
  assert.equal(scorecardMeasured(spec), "Adds up 3 parts: you log 2, one comes from your connected tools.");
});
