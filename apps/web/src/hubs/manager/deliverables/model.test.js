import assert from "node:assert/strict";
import test from "node:test";
import { byMonth, countLine, coverFile, fileKind, latestOf, openFrom, periodBadge, readable, saidIn, withLinks } from "./model.js";

const file = (id, name = `${id}.pdf`) => ({ id, name, uploadedAt: "2026-12-02T09:00:00Z" });
const period = (key, over = {}) => ({
  key, label: key, title: null, start: "2026-12-06", end: "2026-12-12", dueOn: "2026-12-12", state: "delivered", late: false,
  fields: [], items: [], note: null, summary: null, files: [], ...over,
});

test("a file is drawn only when that is safe", () => {
  assert.equal(fileKind(file("a", "Report.PDF")), "pdf");
  assert.equal(fileKind(file("a", "plan.docx")), "words");
  for (const name of ["logo.svg", "logs.zip", "README"]) assert.equal(fileKind(file("a", name)), null);
});

test("the cover is the file that shows most, and the lead is the newest with a file", () => {
  assert.equal(coverFile([file("a", "a.zip"), file("b", "b.png")]).id, "b");
  assert.equal(coverFile([]), null);
  const list = [period("W3", { state: "open" }), period("W2"), period("W1", { files: [file("a")] })];
  assert.equal(latestOf(list).key, "W1");
  assert.equal(latestOf(list.slice(0, 2)).key, "W2");
});

test("late and missing are said in words", () => {
  assert.equal(periodBadge(period("W1", { state: "missing" })).label, "Missing");
  assert.equal(periodBadge(period("W1", { late: true })).label, "Late");
  assert.equal(periodBadge(period("W1", { state: "open" })).label, "Due 12 Dec");
  assert.equal(periodBadge(period("W1")), null);
  assert.equal(countLine({ delivered: 3, files: 1, late: 1, started: 0, missing: 2 }), "3 handed in, 1 file, 1 late, 2 missing.");
});

test("a link with only a file finds its period, also outside the plan", () => {
  const all = readable({ periods: [period("W2", { files: [file("a"), file("b")] })], otherFiles: [file("c")] });
  assert.deepEqual([openFrom(all, new URLSearchParams("file=b")).period.key, openFrom(all, new URLSearchParams("file=b")).file.id], ["W2", "b"]);
  assert.equal(openFrom(all, new URLSearchParams("file=c")).period.key, "other-files");
  assert.equal(openFrom(all, new URLSearchParams("period=W2")).file.id, "a");
  assert.equal(openFrom(all, new URLSearchParams("file=gone")), null);
  assert.equal(openFrom(all, new URLSearchParams("")), null);
});

test("periods are grouped by month, and the longest thing they wrote speaks for one", () => {
  assert.deepEqual(byMonth([period("W2"), period("W1", { start: "2026-11-29" })]).map((g) => g.name), ["December 2026", "November 2026"]);
  const loose = readable({ periods: [period("W1")], otherFiles: [file("c")] });
  assert.deepEqual(byMonth(loose).map((g) => g.name), ["December 2026", "Other files"]);
  assert.equal(saidIn(period("W1", { fields: [{ kind: "checkbox", value: "Yes, all of it is finished" }, { kind: "text", value: "Shipped it" }], note: "ok" })), "Shipped it");
});

test("only web addresses become links", () => {
  assert.deepEqual(withLinks("See https://x.dev/a. Not javascript:alert(1)"), [
    { text: "See " }, { text: "x.dev/a", href: "https://x.dev/a" }, { text: ". Not javascript:alert(1)" },
  ]);
});
