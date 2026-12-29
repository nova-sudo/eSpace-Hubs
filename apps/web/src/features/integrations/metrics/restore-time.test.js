import test from "node:test";
import assert from "node:assert/strict";

import { byActivity, noDeploysText, restorations, restoreGaps, restoreSummary, runbookState } from "./restore-time.js";
import { deploymentEvents, normalizeGithubActionsRun, normalizeGitlabRun, normalizeJenkinsBuild, pipelineEvents } from "./build-events.js";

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

test("an outage carried over from last quarter still counts once it is fixed", () => {
  const start = new Date(2026, 8, 30, 9).getTime();
  const events = [
    { ts: start, status: "failure", durationMs: MIN, id: "x" },
    { ts: new Date(2026, 9, 5, 9).getTime(), status: "success", durationMs: MIN, id: "y" },
  ];
  const s = restoreSummary([{ name: "a", events }], { now: NOW });
  assert.equal(s.outages, 1);
  assert.equal(s.worstMinutes, 5 * 24 * 60 + 1);
});

test("a retried pipeline shows the failure its green status hides", () => {
  const pipeline = { id: 1, status: "success", ref: "dev", created_at: "2026-11-02T10:00:00Z", updated_at: "2026-11-02T14:10:00Z" };
  const job = { status: "failed", finished_at: "2026-11-02T10:05:00Z" };
  const [o, ...rest] = restorations(pipelineEvents(pipeline, [job]), NOW);
  assert.equal(rest.length, 0);
  assert.equal(o.minutes, 250);
  assert.deepEqual(restorations(pipelineEvents(pipeline, []), NOW), []);
  assert.deepEqual(restorations(pipelineEvents(pipeline, [{ ...job, allow_failure: true }]), NOW), []);
  assert.equal(restorations(pipelineEvents({ ...pipeline, status: "running" }, [job]), NOW)[0].open, true);
});

test("a re-run workflow keeps its failed attempt as the start of the outage", () => {
  const run = (over) => normalizeGithubActionsRun({ id: 5, status: "completed", ...over });
  const events = [
    run({ run_started_at: "2026-11-02T14:00:00Z", updated_at: "2026-11-02T14:10:00Z", conclusion: "success" }),
    run({ run_started_at: "2026-11-02T10:00:00Z", updated_at: "2026-11-02T10:05:00Z", conclusion: "failure" }),
  ];
  assert.equal(restorations(events, NOW)[0].minutes, 250);
});

test("gaps: unreadable, partly read, or cut short inside the quarter", () => {
  const inQuarter = [run(0, "success")];
  const before = [{ ts: new Date(2026, 8, 20).getTime(), status: "success", id: "x" }, ...inQuarter];
  const gaps = (row) => restoreGaps([{ name: "a", events: inQuarter, ...row }], NOW).length;
  assert.equal(gaps({}), 0);
  assert.equal(gaps({ problem: "Jenkins is not connected" }), 1);
  assert.equal(gaps({ partial: true }), 1);
  assert.equal(gaps({ truncated: true }), 1);
  assert.equal(gaps({ truncated: true, events: before }), 0, "the whole quarter was read");
});

const at = (mins) => new Date(T0 + mins * MIN).toISOString();
const deployment = (id, mins) => ({ id, created_at: at(mins), environment: "Staging", ref: "dev" });

test("a failed GitHub deployment is an outage until the next good one", () => {
  const events = [
    ...deploymentEvents(deployment(1, 0), [{ state: "in_progress", created_at: at(1) }, { state: "failure", created_at: at(4) }]),
    ...deploymentEvents(deployment(2, 30), [{ state: "inactive", created_at: at(90) }, { state: "success", created_at: at(36) }]),
  ];
  const [o, ...rest] = restorations(events, NOW);
  assert.equal(rest.length, 0);
  assert.equal(o.minutes, 36, "from the start of the failed one to the end of the good one");
});

test("a deployment repaired in place still shows its failure", () => {
  const events = deploymentEvents(deployment(1, 0), [
    { state: "success", created_at: at(50) },
    { state: "error", created_at: at(5) },
  ]);
  assert.deepEqual(events.map((e) => e.status), ["failure", "success"]);
  assert.equal(restorations(events, NOW)[0].minutes, 50);
});

test("a deploy copied from Coolify counts from when it really ran", () => {
  const copy = (id, from, to) => ({ ...deployment(id, 300), payload: { coolify: `c${id}`, startedAt: at(from), finishedAt: at(to) } });
  const events = [...deploymentEvents(copy(1, 0, 4), [{ state: "failure", created_at: at(301) }]), ...deploymentEvents(copy(2, 30, 36), [{ state: "success", created_at: at(301) }])];
  assert.equal(restorations(events, NOW)[0].minutes, 36);
  // Times that can't be right are left alone.
  const odd = deploymentEvents(copy(3, 400, 500), [{ state: "success", created_at: at(301) }]);
  assert.equal(odd[0].durationMs, MIN);
});

test("a deployment with no result yet proves nothing", () => {
  for (const statuses of [[], undefined, [{ state: "queued", created_at: at(1) }], [{ state: "inactive", created_at: at(1) }]]) {
    assert.deepEqual(deploymentEvents(deployment(1, 0), statuses).map((e) => e.status), ["running"]);
  }
  assert.deepEqual(deploymentEvents({ id: 1 }, []), []);
});

test("an environment that mixes branches is never complete enough to pass", () => {
  const row = { name: "app · Preview", env: { provider: "github", repo: "a/b", environment: "Preview" }, events: [run(0, "success")] };
  assert.deepEqual(restoreGaps([row], NOW), ["app · Preview mixes every branch's deploys"]);
  assert.deepEqual(restoreGaps([{ ...row, env: { ...row.env, environment: "Staging" } }], NOW), []);
});

test("an environment name the host stopped using says when it last deployed", () => {
  // Vercel dropped the project from the name; the old one stayed on the list.
  assert.equal(noDeploysText("2026-07-17T12:00:00Z"), "No deploys this quarter, the last was Jul 17, 2026");
  assert.equal(noDeploysText(null), "No deploys this quarter");
  assert.equal(noDeploysText(undefined), "No deploys this quarter");
});

test("the picker lists names still in use first and marks the rest", () => {
  const names = ["Preview", "Preview – birdy-beta", "Production", "Production – birdy-beta"];
  const deployments = [{ environment: "Production" }, { environment: "Preview" }, { environment: "Production" }];
  assert.deepEqual(byActivity(names, deployments), [
    { name: "Production", idle: false },
    { name: "Preview", idle: false },
    { name: "Preview – birdy-beta", idle: true },
    { name: "Production – birdy-beta", idle: true },
  ]);
  // Unknown is not idle.
  assert.deepEqual(byActivity(["Production"], null), [{ name: "Production", idle: false }]);
  assert.deepEqual(byActivity(null, null), []);
});
