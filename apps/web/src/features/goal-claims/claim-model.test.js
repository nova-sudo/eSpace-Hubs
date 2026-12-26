import assert from "node:assert/strict";
import { test } from "node:test";
import { claimWords, currentClaims, explanationWords, goalOf, partWords } from "./claim-model.js";

const NOW = Date.parse("2026-12-26T10:00:00Z");
const claim = (o) => ({ id: "c", goalId: "g1", kind: "part", subject: "on_call_cover", subjectLabel: "On-call cover", text: "Nights", period: "2026-Q4", status: "pending", decision: null, ...o });

test("a goal and its scorecard parts share claims; the newest one per subject counts", () => {
  const all = [claim({ id: "new" }), claim({ id: "old", status: "declined" }), claim({ id: "other", goalId: "g2" }), claim({ id: "past", period: "2026-Q3" })];
  assert.deepEqual(currentClaims(all, "g1::sc1", NOW).map((c) => c.id), ["new"]);
  assert.equal(goalOf("g1::sc12"), "g1");
  assert.deepEqual(currentClaims(null, "g1"), []);
  assert.deepEqual(currentClaims(all, null), []);
});

test("explanations all count for their year", () => {
  const why = (id, period) => claim({ id, kind: "explanation", subject: "", subjectLabel: "Explanation", period });
  assert.deepEqual(currentClaims([why("a", "2026-Q4"), why("b", "2026-Q1"), why("c", "2025-Q4")], "g1", NOW).map((c) => c.id), ["a", "b"]);
});

test("a saved reading never passes an unconfirmed claim off as a fact", () => {
  const waiting = [claim({})];
  assert.match(partWords(waiting, "on_call_cover", "On-call cover"), /not confirmed yet/);
  assert.equal(partWords([], "on_call_cover", "On-call cover"), "on-call cover: not measured");
  assert.match(partWords([claim({ status: "confirmed", decision: { byName: "Mona" } })], "on_call_cover", "On-call cover"), /confirmed by Mona: Nights/);
  const why = claim({ kind: "explanation", subject: "" });
  assert.equal(explanationWords([why, ...waiting]).length, 1);
  assert.equal(claimWords([why, ...waiting, claim({ kind: "defect" })]).length, 2);
});
