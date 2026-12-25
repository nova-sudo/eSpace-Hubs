import assert from "node:assert/strict";
import test from "node:test";
import type { RawEntry } from "./data.js";
import { loggedSeries, submissionsOf } from "./submissions.js";

const NOW = Date.parse("2026-12-21T10:00:00Z");
let n = 0;
const at = (day: string, value: unknown, note: string | null = null): RawEntry =>
  ({ id: String(n++), ts: Date.parse(`${day}T12:00:00Z`), value, note, source: "widget" }) as RawEntry;

const plan = {
  widget: "COMPOSED",
  fields: [
    { id: "done", kind: "checkbox", label: "This week's deliverable is finished" },
    { id: "met", kind: "checkbox", label: "Reviewed with the lead", optional: true },
    { id: "proof", kind: "text", label: "Evidence: file names or links", optional: true },
  ],
  composed: {
    cadence: "weekly", cycleStart: "2026-11-29", cycleEnd: "2026-12-19",
    periods: [
      { label: "W1 Trial", detail: { deliverables: [{ label: "Sprint logs" }] } },
      { label: "W2 Report" },
      { label: "W3 Sign-off" },
    ],
  },
};
const keys = ["2026-W1", "2026-W2", "2026-W3"];

test("a plan's week shows its newest save once, with what was due", () => {
  // Newest save first, as the store returns them.
  const { list } = submissionsOf(plan, [
    at("2026-12-02", { periodKey: keys[0], values: { done: true, met: false, proof: "Final report" }, evidence: { done: "log.xlsx" } }),
    at("2026-12-02", { periodKey: keys[0], values: { done: false, proof: "Draft" } }, "Still to add: the logs"),
  ], NOW);
  assert.equal(list.length, 1);
  const [s] = list;
  assert.deepEqual([s!.title, s!.start, s!.end, s!.due, s!.done, s!.updates, s!.note], ["W1 Trial", "2026-11-29", "2026-12-05", "Sprint logs", true, 1, null]);
  assert.deepEqual(s!.fields, [
    { label: "This week's deliverable is finished", kind: "checkbox", value: null, evidence: "log.xlsx" },
    { label: "Evidence", kind: "text", value: "Final report", evidence: null },
  ]);
});

test("weeks come newest first, and an unfinished one says so", () => {
  const { list } = submissionsOf(plan, [
    at("2026-12-09", { periodKey: keys[1], values: { done: false } }),
    at("2026-12-02", { periodKey: keys[0], values: { done: true } }),
  ], NOW);
  assert.deepEqual(list.map((s) => [s.title, s.done]), [["W2 Report", false], ["W1 Trial", true]]);
});

test("entries from a plan's team half or a nested period are still listed", () => {
  const { list } = submissionsOf(plan, [at("2026-12-02", { periodKey: `mgmt::${keys[0]}`, values: { x: "Coached two people" } })], NOW);
  assert.equal(list.length, 1);
  assert.deepEqual(list[0]!.items.map((i) => i.text), ["Coached two people"]);
});

test("a counter's week has a total and each entry with its note", () => {
  const spec = { widget: "COUNTER", manual: { cadence: "weekly", unit: "merged PRs" } };
  const { list } = submissionsOf(spec, [at("2026-12-10", 2, "Search filters"), at("2026-12-08", 3), at("2026-12-03", 4)], NOW);
  assert.deepEqual(list.map((s) => [s.total, s.unit, s.items.length]), [[5, "merged PRs", 2], [4, "merged PRs", 1]]);
  assert.deepEqual(list[0]!.items[0], { date: "2026-12-10", text: "2", note: "Search filters", done: null });
  assert.equal(list[0]!.updates, 0);
});

test("other trackers read as words", () => {
  const text = (widget: string, value: unknown) =>
    submissionsOf({ widget, manual: { cadence: "weekly" } }, [at("2026-12-10", value)], NOW).list[0]!.items[0]!.text;
  assert.equal(text("SCALE", 4), "4 of 5");
  assert.equal(text("FREE_TEXT", "Paired on the API"), "Paired on the API");
  assert.equal(text("BEFORE_AFTER", { baseline: 800, current: 400 }), "From 800 to 400");
  assert.equal(text("INCIDENT_LOG", { severity: "P2", downtime: 30, rca: "Bad config" }), "P2, 30 min down. Cause: Bad config");
  assert.equal(text("INCIDENT_LOG", { deliverables: 4 }), "4 deliverables");
});

test("a checklist shows its latest list once", () => {
  const items = (done: boolean) => ({ items: [{ id: "a", label: "Pass the exam", done, evidence: "cert.pdf" }, { id: "b", label: "Share it", done: false }] });
  const { list } = submissionsOf({ widget: "MILESTONE" }, [at("2026-12-10", items(true)), at("2026-12-01", items(false))], NOW);
  assert.equal(list.length, 1);
  assert.deepEqual(list[0]!.items, [
    { date: null, text: "Pass the exam", note: "cert.pdf", done: true },
    { date: null, text: "Share it", note: null, done: false },
  ]);
  assert.deepEqual([list[0]!.done, list[0]!.updates], [false, 1]);
});

test("without periods, each entry is its own submission", () => {
  const { list } = submissionsOf({ widget: "INCIDENT_LOG" }, [at("2026-12-10", { severity: "P1" }), at("2026-12-01", { severity: "P3" })], NOW);
  assert.deepEqual(list.map((s) => [s.start, s.items[0]!.text]), [["2026-12-10", "P1"], ["2026-12-01", "P3"]]);
});

test("nothing logged and no tracker give nothing", () => {
  assert.deepEqual(submissionsOf(plan, [], NOW), { list: [], earlier: 0 });
  assert.deepEqual(submissionsOf(null, [at("2026-12-10", 2)], NOW), { list: [], earlier: 0 });
});

test("a long history stays within its size, counting what was left out", () => {
  const spec = { widget: "FREE_TEXT", manual: { cadence: "weekly" } };
  const entries = Array.from({ length: 45 }, (_, i) =>
    at(new Date(NOW - i * 7 * 86_400_000).toISOString().slice(0, 10), "x".repeat(8_000)));
  const out = submissionsOf(spec, entries, NOW);
  assert.ok(JSON.stringify(out).length < 40_000);
  assert.ok(out.earlier > 0);
  assert.equal(out.list.length + out.earlier, 45);
});

test("attached files sit with their period, even one with nothing else logged", () => {
  const { list } = submissionsOf(plan, [at("2026-12-02", { periodKey: keys[0], values: { done: true } })], NOW, [
    { name: "guide.pdf", periodKey: keys[0]! }, { name: "report.pdf", periodKey: keys[1]! }, { name: "loose.pdf", periodKey: null },
  ]);
  assert.deepEqual(list.map((s) => [s.title, s.files, s.done]), [["W2 Report", ["report.pdf"], null], ["W1 Trial", ["guide.pdf"], true]]);
});

test("each submission has a one-line summary", () => {
  const plans = submissionsOf(plan, [
    at("2026-12-09", { periodKey: keys[1], values: { done: true }, evidence: { done: "report.pdf" } }),
    at("2026-12-02", { periodKey: keys[0], values: { done: true, proof: `Trial log. ${"x".repeat(300)}` }, evidence: { done: "log.xlsx" } }),
  ], NOW).list;
  assert.equal(plans[0]!.summary, "report.pdf");
  assert.match(plans[1]!.summary!, /^Trial log\. x+…$/);
  assert.ok(plans[1]!.summary!.length <= 160);
  const one = (widget: string, value: unknown, note: string | null = null) =>
    submissionsOf({ widget, manual: { cadence: "weekly" } }, [at("2026-12-10", value, note)], NOW).list[0]!.summary;
  assert.equal(one("COUNTER", 3, "Search filters"), "Search filters");
  assert.equal(one("COUNTER", 3), null);
  assert.equal(one("FREE_TEXT", "Paired on the API"), "Paired on the API");
  assert.equal(one("MILESTONE", { items: [{ id: "a", label: "A", done: true }, { id: "b", label: "B" }] }), "1 of 2 done");
});

test("a chart of what was logged has a point per period, with a gap for one nobody filled", () => {
  const save = (day: string, key: string, values: object, evidence?: object) => at(day, { periodKey: key, values, evidence });
  const s = loggedSeries(plan, [
    save("2026-12-16", keys[2]!, { done: true, met: false, proof: "Sign-off mail" }),
    save("2026-12-03", keys[0]!, { done: true, proof: "Final report" }, { done: "log.xlsx" }),
    save("2026-12-02", keys[0]!, { done: false, proof: "Draft" }),
  ], NOW, [{ name: "logs.zip", periodKey: keys[0]! }])!;
  assert.deepEqual(s.points.map((p) => p.value), [4, null, 2]);
  assert.equal(s.measure, "Answers and files handed in");
  const counter = loggedSeries({ widget: "COUNTER", manual: { cadence: "weekly", unit: "merged PRs" } },
    [at("2026-12-17", 2), at("2026-12-03", 4), at("2026-12-02", 1)], Date.parse("2026-12-18T10:00:00Z"))!;
  assert.deepEqual([counter.points.map((p) => p.value).slice(-3), counter.measure], [[5, null, 2], "Merged PRs logged"]);
});

test("a chart without periods counts by month, and nothing logged has no chart", () => {
  const s = loggedSeries({ widget: "FREE_TEXT" }, [at("2026-12-10", "c"), at("2026-10-08", "b"), at("2026-10-03", "a")], NOW)!;
  assert.deepEqual(s.points, [{ label: "Oct", value: 2 }, { label: "Nov", value: null }, { label: "Dec", value: 1 }]);
  assert.equal(loggedSeries(plan, [], NOW), null);
  assert.equal(loggedSeries(null, [at("2026-12-10", 1)], NOW), null);
});

test("a saved day reads as a day, not as a timestamp", () => {
  const only = (widget: string, value: unknown) => submissionsOf({ widget }, [at("2026-12-10", value)], NOW).list[0]!.items[0]!.text;
  assert.equal(only("DATE_LOG", "2026-12-04T00:00:00.000Z"), "4 Dec 2026");
  assert.equal(only("INCIDENT_LOG", { severity: "P2", downtime: 40, resolvedAt: "2026-12-04T10:20:00.000Z" }), "P2, 40 min down. Resolved 4 Dec 2026");
  assert.equal(only("FREE_TEXT", "Shipped 2026-12-04 build"), "Shipped 2026-12-04 build");
});

test("a scorecard's submissions are its parts', each with the part's name", () => {
  const spec = { widget: "SCORECARD", scorecard: { components: [
    { label: "Reviews", widget: "COUNTER", manual: { cadence: "monthly", unit: "reviews" } },
    { widget: "MERGED_COUNT" },
    { label: "Mood", widget: "SCALE", manual: { cadence: "monthly" } },
  ] } };
  const part = (id: string, day: string, value: unknown) => ({ ...at(day, value), goalId: id });
  const { list } = submissionsOf(spec, [part("g::sc0", "2026-12-10", 3), part("g::sc2", "2026-11-09", 4), part("g::sc0", "2026-11-05", 2)], NOW);
  assert.deepEqual(list.map((s) => [s.title, s.label, s.total ?? s.items[0]!.text]), [["Reviews", "Dec", 3], ["Reviews", "Nov", 2], ["Mood", "Nov", "4 of 5"]]);
  assert.equal(new Set(list.map((s) => s.key)).size, 3);
});
