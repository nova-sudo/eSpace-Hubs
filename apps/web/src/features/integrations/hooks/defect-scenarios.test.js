import test from "node:test";
import assert from "node:assert/strict";

import { traceOrigin } from "./trace-origin.js";
import { classifyFix, escapedDefects } from "../metrics/escaped-defects.js";

/**
 * The defect tile end to end, minus the network: a small repo with a real file
 * history, its fixes classified and traced, and the quarter's reading taken.
 * Each case's answer was worked out by hand from the history.
 */

const NOW = new Date(2026, 11, 22, 12).getTime(); // Q4 2026
const DAY = 864e5;

function repo(prs) {
  const list = prs
    .map((p) => ({ ...p, mergedAt: NOW - p.daysAgo * DAY }))
    .sort((a, b) => a.mergedAt - b.mergedAt);
  const byN = new Map(list.map((p) => [p.n, p]));
  const first = new Map();
  for (const p of list) for (const f of p.files) if (!first.has(f)) first.set(f, p.n);
  const mr = (p) => ({
    id: `gh-${p.n}`,
    source: "github",
    number: p.n,
    web_url: `https://github.com/acme/shop/pull/${p.n}`,
    title: p.title,
    description: p.body || "",
    labels: p.labels || [],
    source_branch: p.branch || "",
    jira_issue_types: p.types || {},
    created_at: new Date(p.mergedAt - 6 * 3600e3).toISOString(),
    merged_at: new Date(p.mergedAt).toISOString(),
  });
  const lookups = (p) => ({
    changes: async () => ({
      baseSha: `b${p.n}`,
      files: p.files.map((path) => ({ path, added: first.get(path) === p.n })),
    }),
    lastCommit: async (sha, path) => {
      const base = byN.get(Number(sha.slice(1)));
      const before = list.filter((q) => q.mergedAt < base.mergedAt && q.files.includes(path));
      return before.length ? `c${before[before.length - 1].n}` : null;
    },
    pulls: async (sha) => {
      const q = byN.get(Number(sha.slice(1)));
      return [{ number: q.n, title: q.title, mergedAt: new Date(q.mergedAt).toISOString(), url: "" }];
    },
  });
  return { list, mr, lookups };
}

async function reading(prs) {
  const { list, mr, lookups } = repo(prs);
  const mine = list.filter((p) => p.by === "me").map(mr);
  const fixes = [];
  for (const p of list) {
    const reason = classifyFix(mr(p));
    if (reason) fixes.push({ mr: mr(p), reason, origin: await traceOrigin(mr(p), lookups(p)) });
  }
  return escapedDefects({ mrs: mine, fixes, now: NOW });
}

const MINE = Array.from({ length: 20 }, (_, i) => ({
  n: i + 1, by: "me", title: `Add feature ${i + 1}`, daysAgo: 70 - i * 3, files: [`src/f${i + 1}.js`],
}));
const fix = (n, title, files, over = {}) => ({ n, by: "teammate", title, labels: ["bug"], daysAgo: 8, files, ...over });

test("no marked fix: 0 defects in the quarter's merged PRs", async () => {
  const r = await reading(MINE);
  assert.equal(r.deliverables, 20);
  assert.equal(r.defects.length, 0);
  assert.equal(r.rate, 0);
});

test("a teammate's bug-labelled fix is charged to the PR that wrote the file", async () => {
  const r = await reading([...MINE, fix(80, "Checkout crashes on empty cart", ["src/f3.js"])]);
  assert.deepEqual(r.defects.map((d) => d.origin.number), [3]);
  assert.equal(r.rate, 5);
});

test("a revert names the PR it undoes", async () => {
  const r = await reading([...MINE, fix(81, 'Revert "Add feature 5"', ["src/f5.js"], { labels: [], body: "Reverts acme/shop#5" })]);
  assert.deepEqual(r.defects.map((d) => [d.reason, d.origin.number]), [["revert", 5]]);
});

test("a fix to someone else's file is not charged to me", async () => {
  const r = await reading([...MINE, { n: 60, by: "teammate", title: "Add team page", daysAgo: 40, files: ["src/team.js"] }, fix(82, "Team page shows wrong count", ["src/team.js"])]);
  assert.equal(r.defects.length, 0);
  assert.equal(r.unmatched, 0);
});

test("a fix whose files lead to no PR is reported as unmatched, not as a defect", async () => {
  const r = await reading([...MINE, fix(83, "Pin dependency for crash", ["package-lock.json", "src/brand-new.js"])]);
  assert.equal(r.defects.length, 0);
  assert.equal(r.unmatched, 1);
});

test("a Bug ticket counts; a Story ticket does not", async () => {
  const r = await reading([
    ...MINE,
    fix(84, "SHOP-900 Null check in checkout", ["src/f7.js"], { labels: [], types: { "SHOP-900": "bug" } }),
    fix(85, "SHOP-901 Polish feature 8", ["src/f8.js"], { labels: [], types: { "SHOP-901": "story" } }),
  ]);
  assert.deepEqual(r.defects.map((d) => [d.reason, d.origin.number]), [["ticket", 7]]);
});

test("a hotfix and its back-merge are one defect", async () => {
  const r = await reading([
    ...MINE,
    fix(87, "Hotfix checkout total rounding", ["src/f9.js"], { labels: ["hotfix"], branch: "hotfix/rounding", daysAgo: 9 }),
    fix(88, "Hotfix checkout total rounding", ["src/f9.js"], { labels: ["hotfix"] }),
  ]);
  assert.equal(r.defects.length, 1);
});

test('a "fix:" title alone is not a defect', async () => {
  const r = await reading([...MINE, fix(89, "fix: typo in feature 10", ["src/f10.js"], { labels: [] })]);
  assert.equal(r.defects.length, 0);
});

test("three fixes in twenty PRs read 15%", async () => {
  const r = await reading([
    ...MINE,
    fix(90, "Crash on save", ["src/f2.js"]),
    fix(91, "Wrong total", ["src/f4.js"], { daysAgo: 7 }),
    fix(92, "Broken link", ["src/f6.js"], { daysAgo: 6 }),
  ]);
  assert.equal(r.rate, 15);
});

test("this quarter's fix of last quarter's work counts; last quarter's fix does not", async () => {
  const old = (n, daysAgo, file) => ({ n, by: "me", title: `Legacy ${n}`, daysAgo, files: [file] });
  const now = await reading([...MINE, old(40, 100, "src/old.js"), fix(93, "Legacy export drops rows", ["src/old.js"])]);
  assert.deepEqual(now.defects.map((d) => d.origin.number), [40]);
  assert.equal(now.deliverables, 20);
  const before = await reading([...MINE, old(41, 110, "src/old2.js"), fix(94, "Legacy import fails", ["src/old2.js"], { daysAgo: 88 })]);
  assert.equal(before.defects.length, 0);
});
