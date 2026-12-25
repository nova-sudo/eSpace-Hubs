import test from "node:test";
import assert from "node:assert/strict";

import { buildPacketPayload } from "./build-packet-payload.js";
import { packetChanges } from "./packet-changes.js";
import { readPayload } from "./packet-format.js";
import { renderPacketMarkdown } from "./render-markdown.js";
import { targetText } from "./target-text.js";

const L1 = { id: "l1", title: "Delivery", weightage: 60 };
const counter = { widget: "COUNTER", manual: { cadence: "quarterly", unit: "sessions", target: { op: ">=", value: 6 } } };

function payload(extra = {}) {
  return buildPacketPayload({
    goalReadings: [
      {
        level: "L2",
        goal: { id: "g1", title: "Share knowledge" },
        parentL1: L1,
        spec: counter,
        reading: { value: "4 sessions", status: "on-pace", statusLabel: "Up to date" },
        target: { verdict: "behind", label: "Behind target", tone: "lemon", line: "4 of 6 sessions, 7 days left" },
        evidence: [{ ts: Date.UTC(2026, 11, 3, 12), text: "Testing talk" }],
      },
      {
        level: "L2",
        goal: { id: "g2", title: "Merge 60 pull requests" },
        parentL1: L1,
        spec: { widget: "MERGED_COUNT", source: { target: { op: ">=", value: 60 } } },
        reading: { value: "Not measured, GitHub isn't connected", status: "auto", statusLabel: "Auto-tracked" },
        evidence: [],
      },
    ],
    submitter: { displayName: "Zoë Müller", level: "Senior engineer" },
    summary: "  A good year.  ",
    starred: [{ id: "x", kind: "merged-pr", ref: "!12", title: "Billing", date: "Dec 3", impact: "Cut costs" }],
    ...extra,
  });
}

test("the payload carries the summary, the starred proof and the target result", () => {
  const p = payload();
  assert.equal(p.summary, "A good year.");
  assert.deepEqual(p.starred, [{ ref: "!12", title: "Billing", date: "Dec 3", impact: "Cut costs" }]);
  const [g1, g2] = p.objectives[0].goals;
  assert.equal(g1.target, "≥ 6 sessions per quarter");
  assert.deepEqual(g1.targetResult, { label: "Behind target", tone: "lemon", line: "4 of 6 sessions, 7 days left" });
  assert.equal(g1.status, "on-pace");
  assert.equal(g2.targetResult, null);
  assert.equal(payload({ summary: " ", starred: [] }).summary, null);
});

test("the markdown says what the payload says", () => {
  const md = renderPacketMarkdown(payload());
  for (const line of [
    "# Zoë Müller — Senior engineer",
    "A good year.",
    "- **Status:** Up to date",
    "- **Target:** ≥ 6 sessions per quarter",
    "- **Against the target:** Behind target · 4 of 6 sessions, 7 days left",
    "- **Reading:** Not measured, GitHub isn't connected",
    "- **!12** — Billing _(Dec 3)_",
    "  - _Impact:_ Cut costs",
    "  - Dec 3 — Testing talk",
  ]) {
    assert.ok(md.includes(line), line);
  }
  assert.ok(!md.includes(">="));
});

test("a value the feed didn't confirm is marked in every rendering", () => {
  const p = buildPacketPayload({
    goalReadings: [{ level: "L2", goal: { id: "g" }, parentL1: L1, spec: counter, reading: { value: "12 merged", lastKnown: true } }],
  });
  assert.equal(p.objectives[0].goals[0].reading, "12 merged · last known");
});

test("packets frozen earlier read in plain words", () => {
  const p = readPayload({
    objectives: [
      {
        id: "o",
        goals: [
          { id: "a", target: "<= 120 minutes / quarterly", reading: "3 incidents · Σ 275 minutes / quarterly", evidence: [{ at: "2026-12-22", text: "2026-12-20T19:46:35.764Z" }] },
          { id: "b", target: 4, reading: "0 of 1 quarter · Σ 4 sessions" },
        ],
      },
    ],
  });
  const [a, b] = p.objectives[0].goals;
  assert.equal(a.target, "≤ 120 minutes per quarter");
  assert.equal(a.reading, "3 incidents · 275 minutes this quarter");
  assert.deepEqual(a.evidence, [{ at: "2026-12-20T19:46:35.764Z", text: "Date logged" }]);
  assert.equal(b.target, 4);
  assert.equal(b.reading, "0 of 1 quarter · 4 sessions in total");
  assert.deepEqual([p.summary, p.starred, p.untracked], [null, [], []]);
  assert.doesNotThrow(() => renderPacketMarkdown(p));
});

test("targetText is null when the tracker names no number", () => {
  assert.equal(targetText({ manual: { cadence: "weekly" } }), null);
  assert.equal(targetText({ source: { target: { op: "<=", value: 2 } } }), "≤ 2");
});

test("packetChanges lists new grades, then readings, then goals added and gone", () => {
  const before = [
    { goalId: "a", title: "A", tier: null, reading: "1" },
    { goalId: "b", title: "B", tier: null, reading: "1" },
    { goalId: "c", title: "C", tier: null, reading: "1" },
    { goalId: "d", title: "D", tier: null, reading: "1" },
  ];
  const now = [
    { goalId: "e", title: "E", tier: null, reading: "9" },
    { goalId: "a", title: "A", tier: null, reading: "2" },
    { goalId: "b", title: "B", tier: "achieved", reading: "2" },
    { goalId: "c", title: "C", tier: null, reading: "1" },
  ];
  assert.deepEqual(packetChanges(now, before).map((c) => [c.goalId, c.kind, c.from, c.to]), [
    ["b", "grade", null, "achieved"],
    ["a", "reading", "1", "2"],
    ["e", "added", null, "9"],
    ["d", "removed", "1", null],
  ]);
});
