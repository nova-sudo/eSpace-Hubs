import test from "node:test";
import assert from "node:assert/strict";

import { restorations, restoreSummary, runbookState } from "./restore-time.js";
import { normalizeGithubActionsRun, normalizeGitlabRun, normalizeJenkinsBuild } from "./build-events.js";

const MIN = 60_000;
const NOW = new Date(2026, 10, 20, 12).getTime();
const T0 = new Date(2026, 10, 2, 9).getTime();
/** A run starting `at` minutes in, lasting `mins`. */
const run = (at, status, mins = 5, over = {}) => ({ ts: T0 + at * MIN, status, durationMs: mins * MIN, id: `r${at}`, ...over });

test("an outage runs from the first failed deploy to the end of the next good one", () => {
  const out = restorations([run(90, "success", 10), run(0, "success"), run(30, "failure"), run(50, "failure")], NOW);
  assert.equal(out.length, 1);
  assert.equal(out[0].minutes, 70);
  assert.equal(out[0].open, false);
});

test("cancelled, running and skipped deploys neither start nor end an outage", () => {
  assert.deepEqual(restorations([run(0, "success"), run(10, "failure", 1, { cancelled: true }), run(20, "success")], NOW), []);
  const out = restorations([run(0, "failure"), run(10, "running"), run(20, "unknown"), run(30, "success", 5)], NOW);
  assert.equal(out[0].minutes, 35);
});

test("an environment that never came back is open, with its age so far", () => {
  const [o] = restorations([run(0, "failure")], T0 + 200 * MIN);
  assert.equal(o.open, true);
  assert.equal(o.minutes, 200);
  assert.equal(o.restoredAt, null);
});

test("cancelled runs are told apart from failures on both providers", () => {
  const gh = normalizeGithubActionsRun({ id: 1, run_started_at: "2026-11-02T09:00:00Z", status: "completed", conclusion: "cancelled" });
  assert.equal(gh.cancelled, true);
  assert.equal(gh.status, "failure", "other CI widgets keep reading it as before");
  assert.equal(normalizeJenkinsBuild({ number: 1, timestamp: T0, result: "ABORTED" }, "j").cancelled, true);
  assert.equal(normalizeJenkinsBuild({ number: 2, timestamp: T0, result: "FAILURE" }, "j").cancelled, undefined);
});

test("summary: the worst outage decides, and an open one is never within target", () => {
  const envs = [
    { name: "a", events: [run(0, "success"), run(10, "failure"), run(40, "success", 5)] },
    { name: "b", events: [run(0, "failure"), run(300, "success", 5)] },
  ];
  const s = restoreSummary(envs, { limit: 120, now: NOW });
  assert.equal(s.outages, 2);
  assert.equal(s.within, 1);
  assert.equal(s.pct, 50);
  assert.equal(s.worstMinutes, 305);
  assert.equal(s.deploys, 5);

  // Failing for 30 minutes so far: under the limit, but not restored.
  const open = restoreSummary([{ name: "a", events: [run(0, "failure")] }], { limit: 120, now: T0 + 30 * MIN });
  assert.equal(open.open, 1);
  assert.equal(open.within, 0);
  assert.equal(open.pct, 0);
});

test("no deploys is no reading; deploys that never failed are not a 0-minute restore", () => {
  assert.equal(restoreSummary([{ name: "a", events: [] }], { now: NOW }), null);
  assert.equal(restoreSummary([{ name: "a", events: [run(0, "success", 5, { cancelled: true })] }], { now: NOW }), null);
  const s = restoreSummary([{ name: "a", events: [run(0, "success")] }], { now: NOW });
  assert.equal(s.outages, 0);
  assert.equal(s.worstMinutes, null);
  assert.equal(s.pct, null);
});

test("one environment with no deploys is named, not hidden by the others", () => {
  const s = restoreSummary([{ name: "a", events: [run(0, "success")] }, { name: "b", events: [] }], { now: NOW });
  assert.deepEqual(s.silent, ["b"]);
});

test("only outages that started this quarter, or are still open, count", () => {
  const lastQuarter = new Date(2026, 8, 1).getTime();
  const old = [
    { ts: lastQuarter, status: "failure", durationMs: MIN, id: "x" },
    { ts: lastQuarter + 500 * MIN, status: "success", durationMs: MIN, id: "y" },
    run(0, "success"),
  ];
  assert.equal(restoreSummary([{ name: "a", events: old }], { now: NOW }).outages, 0);
  const stillDown = [{ ts: lastQuarter, status: "failure", durationMs: MIN, id: "x" }, run(0, "failure")];
  assert.equal(restoreSummary([{ name: "a", events: stillDown }], { now: NOW }).open, 1);
});

test("a runbook is found, old, missing, or not set", () => {
  assert.equal(runbookState(null, NOW), "not set");
  assert.equal(runbookState({ missing: true }, NOW), "missing");
  assert.equal(runbookState({ changedAt: "2026-10-01T00:00:00Z" }, NOW), "current");
  assert.equal(runbookState({ changedAt: "2026-01-01T00:00:00Z" }, NOW), "old");
});

test("GitLab deployments use the job's own times; a cancelled one is marked", () => {
  const ev = normalizeGitlabRun({
    id: 7,
    status: "failed",
    ref: "dev",
    created_at: "2026-11-02T08:00:00Z",
    deployable: { started_at: "2026-11-02T09:00:00Z", finished_at: "2026-11-02T09:10:00Z", name: "deploy" },
  });
  assert.equal(ev.status, "failure");
  assert.equal(ev.ts, Date.parse("2026-11-02T09:00:00Z"));
  assert.equal(ev.durationMs, 10 * MIN);
  assert.equal(normalizeGitlabRun({ id: 8, status: "canceled", created_at: "2026-11-02T08:00:00Z" }).cancelled, true);
});
