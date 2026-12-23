import test from "node:test";
import assert from "node:assert/strict";

import { assistedSharePct, isAssisted, DEFAULT_ASSISTED_LABELS } from "./assisted.js";
import { normalizeGithubMergedSearch } from "../api-clients/github-normalize.js";

const merged = (labels, i = 0) => ({
  merged_at: `2026-03-0${(i % 9) + 1}T00:00:00.000Z`,
  labels,
});

test("counts merged PRs carrying any watched label", () => {
  const out = assistedSharePct([
    merged(["claude-code-assisted"], 0),
    merged(["bug"], 1),
    merged(["cursor-assisted", "bug"], 2),
    merged([], 3),
  ]);

  assert.equal(out.assisted, 2);
  assert.equal(out.unassisted, 2);
  assert.equal(out.total, 4);
  assert.equal(out.pct, 50);
});

test("reports which labels were actually seen, not just the count", () => {
  const out = assistedSharePct([
    merged(["claude-code-assisted"], 0),
    merged(["claude-code-assisted"], 1),
  ]);

  assert.deepEqual(out.matched, ["claude-code-assisted"]);
});

test("an empty window is null, not zero percent", () => {
  assert.equal(assistedSharePct([]), null);
  assert.equal(assistedSharePct([{ labels: ["claude-code-assisted"] }]), null, "unmerged ignored");
});

test("a non-empty window with no matches is a real zero", () => {
  const out = assistedSharePct([merged(["bug"], 0), merged([], 1)]);
  assert.equal(out.pct, 0);
  assert.equal(out.total, 2);
  assert.deepEqual(out.matched, []);
});

test("matching is case-insensitive and ignores surrounding whitespace", () => {
  assert.equal(isAssisted({ labels: ["Claude-Code-Assisted"] }), true);
  assert.equal(isAssisted({ labels: ["  ai-assisted  "] }), true);
  assert.equal(isAssisted({ labels: ["assisted"] }), false, "no loose substring match");
});

test("a custom label set replaces the defaults rather than adding to them", () => {
  const mrs = [merged(["claude-code-assisted"], 0), merged(["our-own-tag"], 1)];

  const custom = assistedSharePct(mrs, ["our-own-tag"]);
  assert.equal(custom.assisted, 1);
  assert.deepEqual(custom.matched, ["our-own-tag"]);

  const fallback = assistedSharePct(mrs, []);
  assert.equal(fallback.assisted, 1, "an empty list falls back to the defaults");
  assert.deepEqual(fallback.matched, ["claude-code-assisted"]);
});

test("a PR carrying two watched labels counts once, not twice", () => {
  const out = assistedSharePct([merged(["claude-code-assisted", "ai-assisted"], 0)]);
  assert.equal(out.assisted, 1);
  assert.equal(out.pct, 100);
  assert.deepEqual(out.matched, ["ai-assisted", "claude-code-assisted"]);
});

test("the defaults cover the assistants that actually label pull requests", () => {
  assert.ok(DEFAULT_ASSISTED_LABELS.includes("claude-code-assisted"));
  assert.ok(DEFAULT_ASSISTED_LABELS.every((l) => l === l.toLowerCase()));
});

// The whole point of the metric is that the labels are already on the data
// the app fetches. If the normaliser drops them, the metric silently reads 0%.
test("labels survive GitHub search normalisation", () => {
  const rows = normalizeGithubMergedSearch({
    items: [
      {
        id: 1,
        number: 7,
        title: "Add retry ceiling",
        body: "",
        created_at: "2026-03-01T00:00:00.000Z",
        comments: 0,
        html_url: "https://example.invalid/pr/7",
        labels: [{ name: "Claude-Code-Assisted" }, { name: "bug" }],
        pull_request: { merged_at: "2026-03-02T00:00:00.000Z" },
      },
    ],
  });

  assert.deepEqual(rows[0].labels, ["claude-code-assisted", "bug"]);
  assert.equal(assistedSharePct(rows).pct, 100);
});

test("a PR with no labels field normalises to an empty list, not undefined", () => {
  const rows = normalizeGithubMergedSearch({
    items: [
      {
        id: 2,
        number: 8,
        title: "No labels",
        created_at: "2026-03-01T00:00:00.000Z",
        html_url: "https://example.invalid/pr/8",
        pull_request: { merged_at: "2026-03-02T00:00:00.000Z" },
      },
    ],
  });

  assert.deepEqual(rows[0].labels, []);
  assert.equal(assistedSharePct(rows).pct, 0);
});

// ── label_share: the general form ────────────────────────────────────

import { labelSharePct, listLabelsFromMrs, resolveWatchedLabels } from "./assisted.js";

test("labelSharePct counts any label the spec names, not just assistant ones", () => {
  const out = labelSharePct(
    [merged(["bug"], 0), merged(["Bug", "hotfix"], 1), merged(["feature"], 2), merged([], 3)],
    ["bug"],
  );
  assert.equal(out.assisted, 2);
  assert.equal(out.total, 4);
  assert.equal(out.pct, 50);
  assert.deepEqual(out.matched, ["bug"]);
});

test("labelSharePct returns null with no labels — nothing was measured", () => {
  assert.equal(labelSharePct([merged(["bug"], 0)], []), null);
  assert.equal(labelSharePct([merged(["bug"], 0)], undefined), null);
});

test("resolveWatchedLabels: own list → legacy filter.label → context answer → assistant defaults", () => {
  assert.deepEqual(resolveWatchedLabels({ labels: ["bug"] }, { assisted: true }), ["bug"]);
  assert.deepEqual(resolveWatchedLabels({ filter: { label: " Hotfix " } }), ["hotfix"]);
  assert.deepEqual(resolveWatchedLabels({}, { ctxLabels: ["Tech-Debt", ""] }), ["tech-debt"]);
  assert.deepEqual(resolveWatchedLabels({}, { assisted: true }), [...DEFAULT_ASSISTED_LABELS]);
  // LABEL_SHARE with nothing to watch is empty, not the assistant defaults.
  assert.deepEqual(resolveWatchedLabels({}, { assisted: false }), []);
  assert.deepEqual(resolveWatchedLabels(null), []);
});

test("listLabelsFromMrs: every label seen, most frequent first, once per PR", () => {
  const out = listLabelsFromMrs([
    merged(["bug", "BUG"], 0), // duplicate on one PR counts once
    merged(["bug", "hotfix"], 1),
    merged(["docs"], 2),
    { merged_at: null, labels: ["open-too"] }, // listing is not gated on merge state
  ]);
  assert.deepEqual(out, [
    { label: "bug", count: 2 },
    { label: "docs", count: 1 },
    { label: "hotfix", count: 1 },
    { label: "open-too", count: 1 },
  ]);
});

// ── Claude Code's own signature, quarters, delivery time ─────────────

import {
  assistedByQuarter,
  assistedTurnaround,
  hasAssistantSignature,
  watchesSignature,
} from "./assisted.js";

const SIGNED = "Adds retries.\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)";

test("Claude Code's signature counts; talking about Claude Code does not", () => {
  assert.equal(hasAssistantSignature({ description: SIGNED }), true);
  assert.equal(hasAssistantSignature({ description: "Fix\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" }), true);
  assert.equal(hasAssistantSignature({ description: "Adds a Claude Code setup page to settings" }), false);
  assert.equal(hasAssistantSignature({ description: "Co-Authored-By: Claudette Roy <c@example.com>" }), false);
  assert.equal(hasAssistantSignature({ description: "Docs: PRs generated with Claude Code need a second reviewer" }), false);
  assert.equal(hasAssistantSignature({ description: "<sub>🤖 Generated with Claude Code</sub>" }), true);
  assert.equal(hasAssistantSignature({}), false);
});

test("Claude Code on the web's footer counts too", () => {
  // What Claude Code on the web writes at the end of a PR it opens.
  const web =
    '<!-- claude-projects-attribution: {"github_login":"someone"} -->\n' +
    "_Requested by **NOVA** · [project thread](https://claude.ai/code/project/x)_\n\n" +
    "## Summary\nAdds a thing.\n\n_Generated by [Claude Code](https://claude.ai/code)_";
  assert.equal(hasAssistantSignature({ description: web }), true);
  assert.equal(hasAssistantSignature({ description: "Fix\n\nGenerated by Claude Code" }), true);
  assert.equal(hasAssistantSignature({ description: "Fix\n\n*Generated by [Claude Code](https://claude.ai/code)*" }), true);
  // Only the footer counts: the request line and prose mentions do not.
  assert.equal(
    hasAssistantSignature({ description: "_Requested by **NOVA** · [project thread](https://claude.ai/code/project/x)_" }),
    false,
  );
  assert.equal(hasAssistantSignature({ description: "Docs: PRs generated by Claude Code need a second reviewer" }), false);
  assert.equal(hasAssistantSignature({ description: "This page was generated by Claude Code last week" }), false);
});

test("a signed PR with no label counts only when signatures are watched", () => {
  const mrs = [
    { ...merged([], 0), description: SIGNED },
    { ...merged(["claude-code-assisted"], 1), description: SIGNED },
    merged([], 2),
    merged([], 3),
  ];
  assert.equal(assistedSharePct(mrs).assisted, 1);
  const out = assistedSharePct(mrs, undefined, { signature: true });
  assert.equal(out.assisted, 2, "label and signature on one PR count once");
  assert.equal(out.bySignature, 1, "only the PR no label would have found");
  assert.equal(out.pct, 50);
});

test("a goal that names its own labels does not count signatures", () => {
  assert.equal(watchesSignature({}, { assisted: true }), true);
  assert.equal(watchesSignature({ labels: ["copilot-assisted"] }, { assisted: true }), false);
  assert.equal(watchesSignature({ filter: { label: "x" } }, { assisted: true }), false);
  assert.equal(watchesSignature({}, { assisted: true, ctxLabels: ["x"] }), false);
  assert.equal(watchesSignature({}, { assisted: false }), false);
});

test("quarters run up to now, and one with no merges is null rather than 0%", () => {
  const at = (month, day, labels) => ({ merged_at: new Date(2026, month, day).toISOString(), labels });
  const out = assistedByQuarter(
    [at(1, 3, ["claude-code-assisted"]), at(1, 4, []), at(7, 2, [])],
    undefined,
    { now: new Date(2026, 8, 30).getTime() },
  );
  assert.deepEqual(
    out.map((q) => [q.key, q.pct, q.assisted, q.total]),
    [["2026-Q1", 50, 1, 2], ["2026-Q2", null, 0, 0], ["2026-Q3", 0, 0, 1]],
  );
});

test("delivery time is split by whether Claude was used, null when a side is empty", () => {
  const pr = (days, labels) => ({
    created_at: "2026-03-01T00:00:00.000Z",
    merged_at: new Date(Date.UTC(2026, 2, 1 + days)).toISOString(),
    labels,
  });
  assert.deepEqual(
    assistedTurnaround([pr(1, ["claude-code-assisted"]), pr(3, ["claude-code-assisted"]), pr(5, [])]),
    { assistedDays: 2, otherDays: 5 },
  );
  assert.deepEqual(assistedTurnaround([pr(1, ["claude-code-assisted"])]), { assistedDays: 1, otherDays: null });
});
