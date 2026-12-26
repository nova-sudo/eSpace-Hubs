import test from "node:test";
import assert from "node:assert/strict";
import {
  canDisputeDefects, canExplain, claimInWords, claimParts, claimPeriod, clearedDefects, goalNeeds, handLoggedParts, isCurrentClaim,
  defectKey,
} from "./needs.js";

const restore = (environments) => ({ widget: "RESTORE_TIME", source: { provider: "combined", metric: "restore_time", environments } });
const prod = { provider: "github", repo: "acme/hubs", environment: "Production" };

test("a restore goal names each missing runbook, and blocks without environments", () => {
  assert.deepEqual(goalNeeds(restore([])).map((n) => [n.kind, n.blocking]), [["environments", true]]);
  const [need] = goalNeeds(restore([prod, { ...prod, environment: "Staging", runbook: "https://github.com/acme/hubs/blob/main/RUN.md" }]));
  assert.equal(need.kind, "runbook");
  assert.equal(need.text, "Add the runbook link for hubs · Production");
  assert.equal(need.blocking, false);
  assert.equal(need.fix, "settings");
});

test("labels count as picked from the settings or from an answer", () => {
  const spec = { widget: "LABEL_SHARE", source: { metric: "label_share" }, context: { required: true, questions: [{ id: "l", kind: "label_select", prompt: "Which labels?" }] } };
  assert.deepEqual(goalNeeds(spec, { answers: { l: ["bug"] } }), []);
  assert.deepEqual(goalNeeds(spec, { answers: {} }).map((n) => n.kind), ["answer", "labels"]);
  assert.deepEqual(goalNeeds({ ...spec, context: null, source: { metric: "label_share", labels: ["docs"] } }), []);
  // Answers that aren't loaded are never reported as missing.
  assert.deepEqual(goalNeeds(spec), []);
});

test("build goals need their job or repo", () => {
  const spec = (provider, filter) => ({ widget: "LEAD_TIME", source: { provider, metric: "lead_time", filter } });
  assert.equal(goalNeeds(spec("jenkins"))[0].kind, "job");
  assert.equal(goalNeeds(spec("github_actions"))[0].kind, "repo");
  assert.deepEqual(goalNeeds(spec("github_actions", { repo: "a/b" })), []);
});

test("nothing is asked for while someone else has the goal", () => {
  const spec = restore([]);
  for (const extra of [{ delegated: { delegated: true } }, { untrackable: { reason: "x" } }, { approval: { status: "pending" } }]) {
    assert.deepEqual(goalNeeds({ ...spec, ...extra }), []);
  }
  assert.deepEqual(goalNeeds(null), []);
});

test("a scorecard's needs name the part, and its hand-logged parts keep their own id", () => {
  const spec = {
    widget: "SCORECARD",
    scorecard: { components: [{ widget: "RESTORE_TIME", label: "Uptime", source: { metric: "restore_time" } }, { widget: "COUNTER", manual: { cadence: "month" } }] },
  };
  assert.deepEqual(goalNeeds(spec).map((n) => [n.text, n.part]), [["Uptime: Pick the environments you keep running", 0]]);
  assert.deepEqual(handLoggedParts(spec, "g1").map((p) => [p.id, p.label]), [["g1::sc1", "Counter"]]);
  assert.deepEqual(claimParts(spec).map((p) => p.id), ["on_call_cover"]);
  assert.equal(canExplain(spec), true);
  assert.equal(canDisputeDefects(spec), false);
});

test("a claim speaks for its own period only", () => {
  const now = Date.parse("2026-12-26T00:00:00Z");
  assert.equal(claimPeriod(now), "2026-Q4");
  assert.equal(isCurrentClaim({ kind: "part", period: "2026-Q4" }, now), true);
  assert.equal(isCurrentClaim({ kind: "part", period: "2026-Q3" }, now), false);
  assert.equal(isCurrentClaim({ kind: "explanation", period: "2026-Q1" }, now), true);
  assert.equal(isCurrentClaim({ kind: "explanation", period: "2025-Q4" }, now), false);
  assert.equal(isCurrentClaim({ kind: "defect", period: "2024-Q1" }, now), true);
});

test("only a confirmed dispute clears a defect, and words say who confirmed", () => {
  const c = { kind: "defect", subject: "gh:1", subjectLabel: "Fix login", text: "Not\nmine", period: "2026-Q4" };
  assert.equal(clearedDefects([{ ...c, status: "pending" }, { ...c, status: "declined" }]).size, 0);
  assert.ok(clearedDefects([{ ...c, status: "confirmed" }]).has("gh:1"));
  assert.match(claimInWords({ ...c, status: "pending" }), /not confirmed yet: Not mine$/);
  assert.match(claimInWords({ ...c, status: "confirmed", decision: { byName: "Dana" } }), /confirmed by Dana/);
  assert.doesNotMatch(claimInWords({ ...c, status: "declined" }), /Not mine/);
});

test("the same fix is one dispute however its address was pasted", () => {
  const key = "https://github.com/acme/web/pull/41";
  for (const url of [key, "https://github.com/Acme/Web/pull/41/files?x=1#r2", " https://github.com/acme/web/pull/41/ "]) assert.equal(defectKey(url), key);
  assert.equal(defectKey("https://gitlab.acme.io/a/b/-/merge_requests/7/diffs"), "https://gitlab.acme.io/a/b/-/merge_requests/7");
  assert.equal(defectKey("gh-123"), "gh-123");
});
