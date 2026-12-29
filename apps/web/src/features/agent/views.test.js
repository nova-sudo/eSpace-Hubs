import test from "node:test";
import assert from "node:assert/strict";
import { panelGeometry, slotsFor, ticksFor } from "./blocks/explore-geometry.js";
import { behind, byOptions, filtersOf, formOptions, rangeOf, withBy, withFilter, withRange } from "./blocks/explore-options.js";
import { findRows, nextSort, sortRows } from "./blocks/table-sort.js";
import { whatIfGeometry } from "./blocks/what-if-geometry.js";
import { editContent } from "./conversation.js";
import { editBlock, hasWritten, replacedAsk, viewFrom, viewsFor } from "./view-edits.js";
import { addCard, EMPTY, editPiece } from "../../lib/arrangement.js";

const s = (name, values, over = {}) => ({ name, values, ...over });

test("a scale has round numbers around what is drawn, whole ones for counts", () => {
  assert.deepEqual(ticksFor(0, 7, true), [0, 2, 4, 6, 8]);
  assert.deepEqual(ticksFor(0, 1, true), [0, 1]);
  assert.deepEqual(ticksFor(0, 0, true), [0, 1]);
  assert.deepEqual(ticksFor(0, 0.7, false), [0, 0.2, 0.4, 0.6, 0.8]);
});

test("stacked parts stand on each other; side by side they share one scale", () => {
  const series = [s("a", [2, 0]), s("b", [6, 4])];
  const stacked = panelGeometry({ form: "stacked", labels: ["x", "y"], series });
  assert.deepEqual(stacked.series.map((x) => [x.from, x.heights]), [[[0, 0], [25, null]], [[25, 0], [75, 50]]]);
  const beside = panelGeometry({ form: "columns", labels: ["x", "y"], series });
  assert.deepEqual(beside.series[1].heights.map(Math.round), [100, 67]);
  assert.deepEqual(panelGeometry({ form: "columns", labels: ["x", "y"], series: [s("a", [null, 1])] }).empty, [true, false]);
});

test("a series keeps its colour when a filter takes others away", () => {
  const first = slotsFor(new Map(), ["web", "api", "docs"]);
  const second = slotsFor(first, ["api", "infra"]);
  assert.equal(second.get("api"), 2);
  assert.equal(second.get("infra"), 1);
  assert.equal(slotsFor(new Map(), ["a", "b", "c", "d", "e"]).get("e"), null);
});

const prs = { series: [{ of: "pull_requests", where: { repo: "a/b" } }], by: "month", form: "line", from: "2026-01-01" };

test("what the person changes becomes the next question", () => {
  assert.equal(rangeOf(prs), "");
  assert.deepEqual(withRange(prs, "this_quarter"), { series: prs.series, by: "month", form: "line", range: "this_quarter" });
  assert.equal(withBy(prs, "week").form, "line");
  assert.equal("form" in withBy(prs, "repo"), false, "a line doesn't fit groups");
  assert.deepEqual(withFilter(prs, "repo", "").series, [{ of: "pull_requests" }]);
  assert.deepEqual(withFilter(prs, "label", "bug").series[0].where, { repo: "a/b", label: "bug" });
});

test("only controls that fit the data are offered", () => {
  const choices = { repo: ["a/b", "a/c"], label: ["no label"], type: [], status: ["merged"] };
  assert.deepEqual(filtersOf({ ask: prs, choices }).map((f) => [f.field, f.value]), [["repo", "a/b"]]);
  assert.deepEqual(filtersOf({ ask: { series: [{ of: "goal" }] }, choices }), []);
  assert.deepEqual(filtersOf({ ask: { series: [{ of: "builds", where: { repo: "x" } }, { of: "builds", where: { repo: "y" } }] }, choices }), []);
  assert.deepEqual(byOptions({ series: [{ of: "goal" }], by: "month" }).map((o) => o.value), ["day", "week", "month", "quarter"]);
  const block = (unit, n, by) => ({ ask: { series: [], by }, panels: [{ unit, series: Array(n).fill(s("a", [])) }] });
  assert.deepEqual(formOptions(block("%", 2, "month")).map((o) => o.value), ["line", "area", "columns", "rows"]);
  assert.deepEqual(formOptions(block("builds", 2, "repo")).map((o) => o.value), ["columns", "rows", "stacked"]);
});

test("a place on the chart opens to what it is made of, series by series", () => {
  const block = { panels: [{ series: [s("a", [])] }, { series: [s("b", [])] }], items: [{ x: 1, s: 1, title: "two" }, { x: 0, s: 0, title: "one" }] };
  assert.deepEqual(behind(block, 1), [{ name: "b", items: [block.items[0]] }]);
});

test("tables sort by number, day or word, with empty cells last", () => {
  const by = (cells, down) => sortRows(cells.map((c) => [c]), { column: 0, down }).map(([c]) => c);
  assert.deepEqual(by(["82%", "9%", "", "100%"], false), ["9%", "82%", "100%", ""]);
  assert.deepEqual(by(["82%", "9%", "", "100%"], true), ["100%", "82%", "9%", ""]);
  assert.deepEqual(by(["3 Mar", "12 Jan", "1 Dec"], false), ["12 Jan", "3 Mar", "1 Dec"]);
  assert.deepEqual(by(["W12", "W2"], false), ["W2", "W12"]);
  assert.deepEqual([nextSort(null, 1), nextSort({ column: 1, down: false }, 1), nextSort({ column: 1, down: true }, 1)], [{ column: 1, down: false }, { column: 1, down: true }, null]);
  assert.deepEqual(findRows([["Api", "1"], ["Web", "2"]], " we "), [["Web", "2"]]);
});

const DAY = 86_400_000;
const projection = { have: 4, start: 0, now: 70 * DAY, end: 140 * DAY, every: "week", most: 2, limit: false, levels: [{ name: "Achieved", value: 6 }, { name: "Over", value: 6.2 }], history: [] };

test("the projection ends where the pace takes it, and close names don't overlap", () => {
  const g = whatIfGeometry(projection, 0.4);
  assert.equal(g.total, 8);
  assert.equal(g.now, 50);
  assert.ok(g.end > 0 && g.end < g.have);
  assert.ok(Math.abs(g.levels[0].label - g.levels[1].label) >= 11);
  assert.equal(whatIfGeometry(projection, 2).end, null, "it leaves the plot at the top");
});

const view = { title: "PRs", blocks: [{ type: "facts", from: 0 }, { type: "explore", from: 1, ask: { by: "month" }, labels: [] }], request: { title: "PRs", blocks: [{ type: "facts" }, { type: "explore", width: "half", by: "month", split: "repo" }] } };

test("a change by hand changes what is drawn and what it was asked as", () => {
  const asked = view.request.blocks[1];
  const next = editBlock(view, 1, { block: { form: "line" }, ask: replacedAsk(asked, { by: "week" }) });
  assert.deepEqual(next.request.blocks[1], { type: "explore", width: "half", by: "week" });
  assert.equal(next.blocks[1].from, 1);
  assert.equal(view.blocks[1].form, undefined);

  const part = { id: "v1", kind: "view", content: view };
  const c = editContent({ turns: [{ id: "t", parts: [part] }] }, view, next);
  assert.equal(c.turns[0].parts[0].content, next);
  const page = editPiece(addCard(EMPTY, { turnId: "t", part }), view, next);
  assert.equal(page.pieces[0].part.content, next);
  assert.deepEqual(viewsFor(page.pieces, c.turns), [{ id: "v1", ...next.request }], "the page and the conversation hold one view");
});

test("the agent hears of three views, what is on the page first", () => {
  const part = (id) => ({ id, kind: "view", content: { ...view, request: { title: id, blocks: [{ type: "facts" }] } } });
  const turns = [{ parts: [part("a"), part("b")] }, { parts: [part("c")] }];
  assert.deepEqual(viewsFor([{ part: part("a") }], turns).map((v) => v.id), ["a", "c", "b"]);
  assert.deepEqual(viewsFor([{ kind: "plan_action" }], [{ parts: [{ id: "x", kind: "view", content: { title: "old", blocks: [] } }] }]), []);
});

test("a pinned view is put together again, without the parts that are gone", () => {
  const pinned = { title: "T", blocks: [{ type: "facts" }, { type: "explore" }] };
  const [content, missing] = viewFrom(pinned, [{ blocks: [], problem: "Gone." }, { blocks: [{ type: "explore" }] }]);
  assert.deepEqual([content.blocks, missing, content.request.blocks.length], [[{ type: "explore", from: 1 }], ["Gone."], 2]);
  assert.equal(hasWritten(pinned.blocks), true);
  assert.equal(hasWritten([{ type: "explore" }]), false);
});
