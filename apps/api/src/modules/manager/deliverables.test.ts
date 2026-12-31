import assert from "node:assert/strict";
import test from "node:test";
import type { PublicEvidenceFile } from "../goal-evidence/files.js";
import { deliverablesOf, type SavedEntry } from "./deliverables.js";
import { trackerStartedAt } from "./goal-health.js";

const NOW = Date.parse("2026-12-21T10:00:00Z");
const plan = {
  widget: "COMPOSED",
  fields: [
    { id: "done", kind: "checkbox", label: "Finished" },
    { id: "proof", kind: "text", label: "Evidence", optional: true },
  ],
  composed: {
    cadence: "weekly", cycleStart: "2026-11-29", cycleEnd: "2026-12-26",
    periods: [
      { label: "Trial", dueAt: "2026-12-03", detail: { deliverables: [{ label: "Sprint logs" }] } },
      { label: "Report", detail: { deliverables: [{ label: "A report" }] } }, { label: "Sign-off" }, { label: "Wrap-up" },
    ],
  },
};
let n = 0;
const entry = (day: string, periodKey: string | null, values: object = { done: true }): SavedEntry => ({
  id: `e${n++}`, ts: Date.parse(`${day}T12:00:00Z`), savedAt: Date.parse(`${day}T12:00:00Z`), note: null, source: "widget",
  value: { periodKey, values },
});
const file = (name: string, periodKey: string | null, day: string): PublicEvidenceFile =>
  ({ id: name, name, contentType: "application/pdf", size: 10, periodKey, uploadedAt: `${day}T09:00:00.000Z` });
const read = (entries: SavedEntry[], files: PublicEvidenceFile[], over: object = {}) =>
  deliverablesOf({ spec: plan, entries, files, now: NOW, owed: true, ...over });

test("every period that has begun is there, with its files, what was due and what is missing", () => {
  const out = read([entry("2026-12-02", "2026-W1")], [
    file("b.pdf", "2026-W1", "2026-12-03"), file("a.pdf", "2026-W1", "2026-12-02"), file("loose.pdf", null, "2026-12-01"),
  ]);
  assert.deepEqual(out.periods.map((p) => [p.title, p.state, p.dueOn, p.files.map((f) => f.id)]), [
    ["Wrap-up", "open", "2026-12-26", []],
    ["Sign-off", "missing", "2026-12-19", []],
    ["Report", "missing", "2026-12-12", []],
    ["Trial", "delivered", "2026-12-03", ["a.pdf", "b.pdf"]],
  ]);
  assert.equal(out.periods[2]!.due, "A report");
  assert.deepEqual(out.otherFiles.map((f) => f.id), ["loose.pdf"]);
  assert.deepEqual(out.counts, { delivered: 1, started: 0, missing: 2, late: 0, files: 3 });
});

test("late is judged by the first file, else the first save, against the plan's own date", () => {
  const late = (entries: SavedEntry[], files: PublicEvidenceFile[]) => read(entries, files).periods.find((p) => p.title === "Trial")!.late;
  assert.equal(late([entry("2026-12-03", "2026-W1")], []), false);
  assert.equal(late([entry("2026-12-04", "2026-W1")], []), true);
  assert.equal(late([entry("2026-12-02", "2026-W1")], [file("x", "2026-W1", "2026-12-05")]), true);
  assert.equal(late([entry("2026-12-20", "2026-W1")], [file("x", "2026-W1", "2026-12-02")]), false);
});

test("an entry filled in afterwards is dated by when it was written; without that date nothing is called late", () => {
  const backfilled = { ...entry("2026-12-02", "2026-W1"), savedAt: Date.parse("2026-12-20T00:00:00Z") };
  assert.equal(read([backfilled], []).periods.at(-1)!.late, true);
  const old = read([{ ...backfilled, savedAt: null }], []).periods.at(-1)!;
  assert.deepEqual([old.late, old.handedInAt], [false, null]);
});

test("saved but not finished is started, unless a file came with it", () => {
  const draft = entry("2026-12-02", "2026-W1", { done: false });
  assert.equal(read([draft], []).periods.at(-1)!.state, "started");
  assert.equal(read([draft], [file("x", "mgmt::2026-W1", "2026-12-02")]).periods.at(-1)!.state, "delivered");
});

test("periods from before the tracker are not missing, and an automatic goal owes none", () => {
  const out = read([], [], { spec: { ...plan, createdAt: "2026-12-14T00:00:00Z" } });
  assert.deepEqual(out.periods.map((p) => p.title), ["Wrap-up", "Sign-off"]);
  assert.deepEqual(read([], [], { spec: { widget: "MERGED_COUNT" }, owed: false }).periods, []);
  assert.deepEqual(read([], [], { spec: null }).periods, []);
});

test("a plan without periods is one record with every file", () => {
  const spec = { ...plan, composed: { cadence: null } };
  const out = read([entry("2026-12-02", null)], [file("a", null, "2026-12-02")], { spec });
  assert.deepEqual(out.periods.map((p) => [p.state, p.late, p.files.length]), [["delivered", false, 1]]);
  assert.deepEqual(out.otherFiles, []);
});

test("a counter's weeks carry their files and gaps too", () => {
  const spec = { widget: "COUNTER", createdAt: "2026-12-07T00:00:00Z", manual: { cadence: "weekly", unit: "reviews" } };
  const first = deliverablesOf({ spec, entries: [{ ...entry("2026-12-09", null), value: 3 }], files: [], now: NOW, owed: true });
  const done = first.periods.find((p) => p.state === "delivered")!;
  assert.equal(done.total, 3);
  assert.ok(first.counts.missing >= 1);
  const again = deliverablesOf({ spec, entries: [], files: [file("a", done.key, "2026-12-09")], now: NOW, owed: true });
  assert.deepEqual(again.periods.find((p) => p.key === done.key)!.files.map((f) => f.id), ["a"]);
});

test("a tracker starts on the day it was made, or its first entry, but not before approval", () => {
  const d = (s: string) => new Date(`${s}T00:00:00Z`);
  assert.deepEqual(trackerStartedAt(d("2026-03-01"), null, null), d("2026-03-01"));
  assert.deepEqual(trackerStartedAt(d("2026-03-01"), d("2026-02-01"), {}), d("2026-02-01"));
  assert.deepEqual(trackerStartedAt(d("2026-03-01"), d("2026-02-01"), { approval: { status: "approved", reviewedAt: "2026-04-01T00:00:00Z" } }), d("2026-04-01"));
  assert.deepEqual(trackerStartedAt(d("2026-03-01"), null, { approval: { status: "pending", reviewedAt: "2026-04-01T00:00:00Z" } }), d("2026-03-01"));
});
