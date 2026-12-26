import test from "node:test";
import assert from "node:assert/strict";
import { defectKey } from "@espace-devhub/shared/goal-specs";

import {
  classifyFix,
  defectGaps,
  disputedFixes,
  escapedDefects,
  isMajorFix,
  mrKey,
  pickOrigin,
  repairedPaths,
  revertedNumber,
  rootCauseFrom,
} from "./escaped-defects.js";

const NOW = new Date(2026, 10, 20).getTime(); // Q4
const day = (month, d) => new Date(2026, month, d, 12).toISOString();
const pr = (number, over = {}) => ({
  id: `gh-${number}`,
  source: "github",
  number,
  web_url: `https://github.com/acme/app/pull/${number}`,
  title: `PR ${number}`,
  description: "",
  labels: [],
  created_at: day(9, 5),
  merged_at: day(9, 6),
  ...over,
});

test("classifyFix: revert, label, hotfix and bug ticket are defects; a fix: title is not", () => {
  assert.equal(classifyFix(pr(1, { title: 'Revert "Add retries"' })), "revert");
  assert.equal(classifyFix(pr(1, { labels: ["bug"] })), "label");
  assert.equal(classifyFix(pr(1, { labels: ["type::bug"] })), "label");
  assert.equal(classifyFix(pr(1, { labels: ["kind/hotfix"] })), "label");
  assert.equal(classifyFix(pr(1, { labels: ["bugsnag", "debug"] })), null);
  assert.equal(classifyFix(pr(1, { title: "Hotfix: login loop" })), "hotfix");
  assert.equal(classifyFix(pr(1, { source_branch: "hotfix/login" })), "hotfix");
  assert.equal(classifyFix(pr(1, { jira_issue_types: { "PAY-1": "bug" } })), "ticket");
  assert.equal(classifyFix(pr(1, { title: "fix: login loop" })), null);
  assert.equal(classifyFix(pr(1, { title: "Add hotfix runbook" })), null);
});

test("a revert of a revert puts the work back, so it is not a defect", () => {
  assert.equal(classifyFix(pr(1, { title: 'Revert "Revert "Add retries""' })), null);
});

test("revertedNumber reads the PR a revert names, on both hosts", () => {
  assert.equal(revertedNumber(pr(9, { description: "Reverts acme/app#41" })), 41);
  assert.equal(revertedNumber(pr(9, { description: "Reverts #41" })), 41);
  assert.equal(revertedNumber(pr(9, { description: "This reverts merge request !17" })), 17);
  assert.equal(revertedNumber(pr(9, { description: "Reverts other/repo#41" })), null);
  assert.equal(revertedNumber(pr(9, { description: "See #41" })), null);
});

test("repairedPaths skips new files and files that say nothing about the cause", () => {
  assert.deepEqual(
    repairedPaths([
      { path: "src/new.js", added: true },
      { path: "package-lock.json" },
      { path: "CHANGELOG.md" },
      { path: "src/login.test.js" },
      { path: "src/login.js" },
    ]),
    ["src/login.js"],
  );
  assert.equal(repairedPaths(Array.from({ length: 20 }, (_, i) => ({ path: `src/${i}.js` }))).length, 5);
});

test("pickOrigin takes the PR behind most of the repaired files, newest on a tie", () => {
  const a = { key: "a", mergedAt: day(9, 1) };
  const b = { key: "b", mergedAt: day(9, 2) };
  assert.equal(pickOrigin([a, b, a]).key, "a");
  assert.equal(pickOrigin([a, b]).key, "b");
  assert.equal(pickOrigin([null, null]), null);
});

test("rootCauseFrom reads the section and ignores an unfilled template", () => {
  assert.equal(rootCauseFrom("## Root cause\n\nThe token was read twice.\n\n## Fix\nx"), "The token was read twice.");
  assert.equal(rootCauseFrom("**Root cause:** stale cache key"), "stale cache key");
  assert.equal(rootCauseFrom("## Root cause\n<!-- why did it happen -->\n\n## Fix"), null);
  assert.equal(rootCauseFrom("Root cause: N/A"), null);
  assert.equal(rootCauseFrom("We never found it"), null);
  assert.equal(rootCauseFrom(null), null);
});

test("a defect counts against the PR it repairs, not against whoever fixed it", () => {
  const mine = [pr(1), pr(2), pr(3), pr(4)];
  const out = escapedDefects({
    mrs: mine,
    fixes: [
      { mr: pr(50, { labels: ["bug", "critical"] }), reason: "label", origin: { key: mrKey(pr(1)), number: 1 }, rootCause: "x" },
      // I fixed this one, but a colleague's PR broke it.
      { mr: pr(4, { labels: ["bug"] }), reason: "label", origin: { key: mrKey(pr(900)), number: 900 }, rootCause: null },
      { mr: pr(51, { labels: ["bug"] }), reason: "label", origin: null, rootCause: null },
    ],
    now: NOW,
  });
  assert.equal(out.deliverables, 4);
  assert.equal(out.defects.length, 1);
  assert.equal(out.defects[0].origin.number, 1);
  assert.equal(out.rate, 25);
  assert.equal(out.major, 1);
  assert.equal(out.withRootCause, 1);
  assert.equal(out.unmatched, 1);
});

test("defects with no merged PR this quarter are listed but have no rate", () => {
  const old = pr(1, { merged_at: day(6, 6) }); // Q3
  const fix = { mr: pr(50, { labels: ["bug"] }), reason: "label", origin: { key: mrKey(old), number: 1 }, rootCause: null };
  const out = escapedDefects({ mrs: [old], fixes: [fix], now: NOW });
  assert.equal(out.deliverables, 0);
  assert.equal(out.rate, null);
  assert.equal(out.defects.length, 1);
});

test("only fixes merged this quarter count; a clean quarter with merges is a real 0%", () => {
  const fix = { mr: pr(50, { labels: ["bug"], merged_at: day(6, 9) }), reason: "label", origin: { key: mrKey(pr(1)), number: 1 } };
  const out = escapedDefects({ mrs: [pr(1)], fixes: [fix], now: NOW });
  assert.equal(out.rate, 0);
  assert.equal(out.defects.length, 0);
});

test("a defect the manager agreed wasn't theirs leaves the rate, with every fix of that bug", () => {
  const origin = { key: mrKey(pr(1)), number: 1 };
  const url = (n) => `https://github.com/espace/hubs/pull/${n}`;
  const title = "Fix the broken invoice total";
  const fixes = [
    { mr: pr(50, { title, labels: ["bug"], web_url: url(50) }), reason: "label", origin },
    { mr: pr(51, { title, labels: ["bug"], web_url: url(51) }), reason: "label", origin },
    { mr: pr(52, { title: "Fix the lost session cookie", labels: ["bug"], web_url: url(52) }), reason: "label", origin },
  ];
  const mrs = [pr(1), pr(2), pr(3), pr(4)];
  const before = escapedDefects({ mrs, fixes, now: NOW });
  assert.deepEqual([before.defects.length, before.cleared, before.rate], [2, 0, 50]);
  // The back-merge was the one disputed; its twin must not bring the bug back.
  for (const n of [50, 51]) {
    const after = escapedDefects({ mrs, fixes, cleared: new Set([defectKey(url(n))]), now: NOW });
    assert.deepEqual([after.defects.length, after.cleared, after.rate], [1, 1, 25]);
  }
});

test("a dispute can be withdrawn, and the latest entry wins", () => {
  const say = (disputedFix, disputed) => ({ value: { disputedFix, disputed } });
  assert.deepEqual([...disputedFixes([say("gh-50", true), say("gh-9", true), say("gh-9", false)])], ["gh-50"]);
  assert.equal(disputedFixes([{ value: 3 }, {}, null]).size, 0);
});

test("severity comes only from labels", () => {
  assert.equal(isMajorFix(pr(1, { labels: ["severity::critical"] })), true);
  assert.equal(isMajorFix(pr(1, { labels: ["p1"] })), true);
  assert.equal(isMajorFix(pr(1, { labels: ["bug", "p3"] })), false);
});

test("a hotfix and its back-merge, or two PRs for one bug ticket, are one defect", () => {
  const rateOf = (...fixes) =>
    escapedDefects({
      mrs: [pr(1), pr(2)],
      fixes: fixes.map((over, i) => ({ mr: pr(50 + i, over), reason: "hotfix", origin: { key: mrKey(pr(1)), number: 1 } })),
      now: NOW,
    }).defects.length;
  assert.equal(rateOf({ title: "Hotfix: login loops on Safari" }, { title: "hotfix/login loops on safari" }), 1);
  assert.equal(rateOf({ title: "a", jira_issue_types: { "A-1": "bug" } }, { title: "b", jira_issue_types: { "A-1": "bug" } }), 1);
  assert.equal(rateOf({ title: "a", jira_issue_types: { "A-1": "story" } }, { title: "b", jira_issue_types: { "A-1": "story" } }), 2);
  assert.equal(rateOf({ title: "Hotfix" }, { title: "Hotfix" }), 2, "a title that says nothing proves nothing");
});

test("every reason the count may be short is named", () => {
  assert.deepEqual(defectGaps(), []);
  assert.equal(defectGaps({ fixesBeyondCap: 2, reposBeyondCap: 1, listCapped: true, ticketsUnread: 3 }).length, 4);
  assert.match(defectGaps({ ticketsUnread: 3, jiraConnected: false })[0], /Jira is not connected/);
  assert.deepEqual(defectGaps({ jiraConnected: false }), [], "no PR names a ticket, so nothing is missing");
});
