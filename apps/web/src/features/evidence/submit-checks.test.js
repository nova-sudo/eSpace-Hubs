import test from "node:test";
import assert from "node:assert/strict";
import { gapReading, notConnectedText } from "./reading-gap.js";
import { savedReading } from "./saved-reading.js";
import { submitChecks } from "./submit-checks.js";
import { applySections } from "./document-sections.js";
import { extractEvidenceItems } from "./goal-evidence.js";

const both = { narrative: true, goals: true };
const row = (id, reading, status = "auto") => ({ goal: { id, title: id }, reading, status: { status } });

test("a number nothing reads says which tool is missing, never 0", () => {
  const say = (providers, label) => notConnectedText({ providers, label });
  assert.equal(say(["github"], "GitHub"), "Not measured, GitHub isn't connected");
  assert.equal(say(["github", "gitlab"], "GitHub or GitLab"), "Not measured, neither GitHub nor GitLab is connected");
  assert.equal(say(["github", "jira"], "GitHub and Jira"), "Not measured, GitHub and Jira aren't connected");
  assert.equal(gapReading({ missing: null, ready: false }).gap, "setup");
  assert.equal(gapReading({ missing: null, ready: true }).gap, "open");
});

test("a finished document passes every check", () => {
  const checks = submitChecks({ summary: "Good year", include: both, rows: [row("a", { value: "3" }, "on-pace")] });
  assert.ok(checks.every((c) => c.ok));
  assert.deepEqual(checks.map((c) => c.id), ["summary", "tools", "readings"]);
});

test("each gap is named with a way to fix it", () => {
  const off = { value: "x", gap: "connect", missing: "GitHub or GitLab" };
  const checks = submitChecks({
    summary: " ",
    include: both,
    rows: [row("a", off), row("b", { ...off, missing: "GitHub and Jira" }), row("e", { value: "Last saved 90%", saved: true, missing: "GitHub" }), row("c", { gap: "open" }), row("d", { value: "—" }, "not-logged")],
    untracked: [{ id: "u" }],
  });
  const by = Object.fromEntries(checks.map((c) => [c.id, c]));
  assert.equal(by.summary.fix.to, "summary");
  assert.equal(by.tools.text, "3 goals can't be measured now. Not connected: GitHub, GitLab, Jira.");
  assert.deepEqual(by.readings.goals.map((g) => g.id), ["c", "d"]);
  assert.equal(by.trackers.fix.to, "goals");
});

test("a section that is switched off is said, and is not in the document", () => {
  const checks = submitChecks({ summary: "x", include: { narrative: false, goals: false }, rows: [row("a", {})] });
  assert.deepEqual(checks.map((c) => [c.id, c.ok]), [["summary", false], ["goals", false]]);
  const doc = applySections({ include: { narrative: false, goals: false }, narrative: "x", starred: [1], goalReadings: [1], untracked: [1], cycleKey: "2026" });
  assert.deepEqual(doc, { cycleKey: "2026", summary: null, starred: [1], goalReadings: [], untracked: [] });
});

test("a date log reads as its day, not as a timestamp", () => {
  const day = "2026-12-20T19:46:35.764Z";
  const items = extractEvidenceItems([{ ts: 5, value: day }, { ts: 6, value: "2026-12-08", note: "Pairing" }, { ts: 7, value: "A reflection" }], 0);
  assert.deepEqual(items.map((i) => i.text), ["Date logged", "Pairing", "A reflection"]);
  assert.equal(items[0].ts, Date.parse(day));
});

test("a disconnected goal says its last saved number, dated, and never a 0 nobody measured", () => {
  const missing = { providers: ["github"], label: "GitHub" };
  const week = (w, n, more = {}) => ({ week: w, merged: 5, goalReadings: { g: { cumulative: n, ...more } } });
  const say = (widget, snapshots, source) =>
    savedReading({ spec: { widget, source }, goalId: "g", snapshots, missing, now: Date.UTC(2026, 11, 25) })?.value ?? null;
  assert.equal(say("BUILD_PASS_RATE", [week("W51-2026", 90), week("W50-2026", 88)]), "Last saved 90% in W51, GitHub isn't connected now");
  assert.equal(say("MERGED_COUNT", [week("W52-2026", null), week("W51-2025", 1)]), "Last saved 1 merged PR in W51 2025, GitHub isn't connected now");
  assert.equal(say("LABEL_SHARE", [week("W51-2026", 3)], { labelMode: "count" }), "Last saved 3 PRs in W51, GitHub isn't connected now");
  assert.equal(say("MERGED_COUNT", [{ ...week("W52-2026", 0), merged: 0 }]), null);
  assert.equal(say("LEAD_TIME", [week("W51-2026", 2)]), null);
  assert.equal(say("CODE_RUBRIC", [week("W51-2026", 7)]), null);
});
