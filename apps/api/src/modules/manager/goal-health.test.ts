import test from "node:test";
import assert from "node:assert/strict";

import { scorecardParts, scorecardStatus } from "@espace-devhub/shared/goal-specs";
import { displayedVerdict, goalReadiness, locksByGoalId, sharedGoalStatus } from "./goal-health.js";
import { aggregateWindows } from "./goal-detail.js";

const noon = (iso: string) => Date.parse(`${iso}T12:00:00Z`);
const NOW = noon("2026-09-29"); // W40
const counter = { widget: "COUNTER", manual: { cadence: "weekly", unit: "h" } };

test("manager board: a missed due week reads Behind (never 'Tracking')", () => {
  const s = sharedGoalStatus({
    spec: counter,
    readiness: "ready",
    entryTs: [noon("2026-09-02"), noon("2026-09-09")],
    lockedKeys: new Set(),
    createdAt: new Date(noon("2026-09-01")),
    hireDate: null,
    tier: null,
    now: NOW,
  });
  assert.equal(s.status, "behind");
  assert.equal(s.label, "Behind");
  assert.equal(s.tone, "peach");
  assert.match(s.reason ?? "", /Gone quiet/);
  assert.deepEqual(s.logged, { done: 2, due: 4, owed: 2 });
});

test("manager board: settled weeks and this week's gap are On pace", () => {
  const s = sharedGoalStatus({
    spec: counter,
    readiness: "ready",
    entryTs: [noon("2026-09-15")],
    lockedKeys: new Set(["2026-W39"]),
    createdAt: new Date(noon("2026-09-14")),
    hireDate: null,
    tier: null,
    now: NOW,
  });
  assert.equal(s.status, "on-pace");
});

test("manager board: pre-tracker weeks are never owed", () => {
  const s = sharedGoalStatus({
    spec: counter,
    readiness: "ready",
    entryTs: [],
    lockedKeys: new Set(),
    createdAt: new Date(noon("2026-09-28")),
    hireDate: null,
    tier: null,
    now: NOW,
  });
  assert.equal(s.status, "not-logged");
});

test("manager board: readiness, no tracker and auto map to the shared states", () => {
  const base = { entryTs: [], lockedKeys: new Set<string>(), createdAt: null, hireDate: null, tier: null, now: NOW };
  assert.equal(sharedGoalStatus({ ...base, spec: null, readiness: "unclassified" }).label, "No tracker yet");
  assert.equal(sharedGoalStatus({ ...base, spec: counter, readiness: "pending-approval" }).label, "Needs setup");
  assert.equal(
    sharedGoalStatus({ ...base, spec: { widget: "MERGED_COUNT" }, readiness: "ready" }).label,
    "Auto-tracked",
  );
  assert.equal(
    sharedGoalStatus({ ...base, spec: counter, readiness: "ready", tier: "role_model" }).label,
    "Exceeding",
  );
});

test("grade drawer readings are summed per window, newest first", () => {
  const rows = aggregateWindows({
    spec: counter,
    entries: [
      { ts: new Date(noon("2026-09-28")), value: 1 },
      { ts: new Date(noon("2026-09-29")), value: 1.5 },
      { ts: new Date(noon("2026-09-21")), value: 2 },
    ],
    now: NOW,
  });
  assert.deepEqual(
    rows?.map((r) => [r.label, r.total, r.entries, r.unit]),
    [
      ["W40", 2.5, 2, "h"],
      ["W39", 2, 1, "h"],
    ],
  );
});

// ─── which grade counts ──────────────────────────────────────────────

const AI = { tier: "not_achieved" };
const MANAGER = { tier: "achieved" };

test("an AI grade doesn't count on a delegated goal, the manager's does", () => {
  const spec = { ...counter, delegated: { delegated: true } };
  assert.equal(displayedVerdict({ spec, contextComplete: true, manager: null, ai: AI }), null);
  assert.deepEqual(displayedVerdict({ spec, contextComplete: true, manager: MANAGER, ai: AI }), { source: "manager", verdict: MANAGER });
});

test("an AI grade doesn't count on an untrackable goal or before its setup questions are answered", () => {
  const asks = { ...counter, context: { required: true, questions: [{ id: "q" }] } };
  assert.equal(displayedVerdict({ spec: { ...counter, untrackable: { reason: "No data" } }, contextComplete: true, manager: null, ai: AI }), null);
  assert.equal(displayedVerdict({ spec: asks, contextComplete: false, manager: null, ai: AI }), null);
  assert.deepEqual(displayedVerdict({ spec: asks, contextComplete: true, manager: null, ai: AI }), { source: "ai", verdict: AI });
});

test("an AI grade counts again once a goal is taken back", () => {
  const spec = { ...counter, delegated: { delegated: false } };
  assert.deepEqual(displayedVerdict({ spec, contextComplete: true, manager: null, ai: AI }), { source: "ai", verdict: AI });
});

test("a goal's periods come back with their states, inclusive last days, and none for automatic goals", () => {
  const base = {
    readiness: "ready" as const,
    entryTs: [noon("2026-09-02"), noon("2026-09-09")],
    lockedKeys: new Set<string>(),
    createdAt: new Date(noon("2026-09-01")),
    hireDate: null,
    tier: null,
    now: NOW,
  };
  const { periods } = sharedGoalStatus({ ...base, spec: counter });
  assert.equal(periods!.filter((p) => p.state === "owed").length, 2);
  assert.equal(periods!.find((p) => p.state === "current")!.end, "2026-10-03");
  assert.ok(periods!.some((p) => p.state === "before"));
  assert.equal(sharedGoalStatus({ ...base, spec: { widget: "MERGED_COUNT" } }).periods, null);
  assert.equal(sharedGoalStatus({ ...base, spec: counter, readiness: "pending-approval" }).periods, null);
});

// ─── a scorecard's status comes from its parts ───────────────────────

const scorecard = {
  widget: "SCORECARD",
  kind: "hybrid",
  scorecard: {
    components: [
      { label: "First-pass rate", widget: "FIRST_PASS_RATE", kind: "auto" },
      { label: "Bugs fixed", widget: "COUNTER", kind: "manual", manual: { cadence: "weekly" } },
      { label: "Self-rating", widget: "SCALE", kind: "manual", manual: { cadence: "weekly" } },
    ],
  },
};

const scorecardBoard = (ts: Record<string, string[]>, locks: Record<string, string[]> = {}, tier: string | null = null) =>
  sharedGoalStatus({
    spec: scorecard,
    readiness: "ready",
    entryTs: [],
    lockedKeys: new Set(),
    createdAt: new Date(noon("2026-09-14")), // W38: W38 and W39 are due
    hireDate: null,
    tier,
    now: NOW,
    parts: {
      goalId: "g",
      entryTs: (id) => (ts[id] ?? []).map(noon),
      lockedKeys: (id) => new Set(locks[id] ?? []),
    },
  });

test("a scorecard with every part logged is up to date, not 'Not logged'", () => {
  const s = scorecardBoard({ "g::sc1": ["2026-09-15", "2026-09-22"], "g::sc2": ["2026-09-15", "2026-09-22"] });
  assert.equal(s.status, "on-pace");
  assert.deepEqual(s.logged, { done: 4, due: 4, owed: 0 });
  assert.equal(s.periods, null);
});

test("a scorecard names its late part, and a settled week isn't late", () => {
  const ts = { "g::sc1": ["2026-09-15", "2026-09-22"], "g::sc2": ["2026-09-15"] };
  const late = scorecardBoard(ts);
  assert.equal(late.status, "behind");
  assert.match(late.reason ?? "", /^Self-rating: /);
  assert.equal(scorecardBoard(ts, { "g::sc2": ["2026-W39"] }).status, "on-pace");
});

test("the board and the dev's pages read a scorecard with the same rule", () => {
  const spec = { ...scorecard, createdAt: new Date(noon("2026-09-14")).toISOString() };
  for (const [ts, tier] of [
    [{}, null],
    [{ "g::sc1": ["2026-09-15"] }, null],
    [{ "g::sc1": ["2026-09-15", "2026-09-22"] }, "not_achieved"],
    [{ "g::sc1": ["2026-09-15"] }, "role_model"],
  ] as Array<[Record<string, string[]>, string | null]>) {
    const web = scorecardStatus(
      scorecardParts(spec, "g", { readEntries: (id) => (ts[id] ?? []).map((d) => ({ ts: noon(d) })), now: NOW }),
      { tier },
    );
    const { status, label, reason, logged } = scorecardBoard(ts, {}, tier);
    assert.deepEqual({ status, label, reason, logged }, { status: web.status, label: web.label, reason: web.reason, logged: web.logged });
  }
});

test("a scorecard that isn't set up yet still needs setup", () => {
  const s = sharedGoalStatus({
    spec: scorecard, readiness: "needs-context", entryTs: [], lockedKeys: new Set(), createdAt: null, hireDate: null, tier: null, now: NOW,
  });
  assert.equal(s.label, "Needs setup");
});

test("locks are grouped under the part they settle", () => {
  const locks = locksByGoalId(["g::2026-W39", "g::sc1::2026-W39", "bad"]);
  assert.deepEqual([...locks.get("g")!], ["2026-W39"]);
  assert.deepEqual([...locks.get("g::sc1")!], ["2026-W39"]);
  assert.equal(locks.size, 2);
});

test("a goal marked not trackable needs setup, as on the dev's pages", () => {
  const spec = { ...counter, untrackable: { reason: "The survey isn't running yet" } };
  assert.equal(goalReadiness(spec, true), "untrackable");
  assert.equal(goalReadiness({ ...counter, untrackable: null }, true), "ready");
});
