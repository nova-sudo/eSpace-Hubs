import assert from "node:assert/strict";
import test from "node:test";
import { arrangedGoals, layoutArrangement } from "./arrange-layout.js";

const run = (over) => layoutArrangement({ width: 1360, height: 780, focus: ["a"], pieces: [], heights: {}, padBottom: 200, ...over });
const apart = (p, q) => p.x + p.w <= q.x || q.x + q.w <= p.x || p.y + p.h <= q.y || q.y + q.h <= p.y;

test("nothing overlaps or leaves the page, for every mix and size", () => {
  for (const width of [1100, 1360, 1920])
      for (const focus of [0, 1, 2])
        for (const n of [0, 1, 2, 3, 4]) {
          const goalIds = ["g0", "g1"];
          const pieces = Array.from({ length: n }, (_, i) => ({ key: `p${i}`, goalId: goalIds[0] }));
          const r = run({ width, focus: goalIds.slice(0, focus), pieces, heights: { p0: 900 } });
          const all = Object.values(r.rects);
          for (const q of all) assert.ok(q.x >= 0 && q.x + q.w <= width && q.y >= 0 && q.y + q.h + 200 <= r.height);
          all.forEach((p, i) => all.slice(i + 1).forEach((q) => assert.ok(apart(p, q))));
        }
});

test("one goal and a piece: the goal left, the piece right and wider, joined", () => {
  const r = run({ pieces: [{ key: "p", goalId: "a" }] });
  assert.ok(r.rects["g:a"].x < r.rects.p.x && r.rects["g:a"].w < r.rects.p.w);
  assert.deepEqual(r.links.map((l) => [l.from, l.to]), [["g:a", "p"]]);
});

test("two goals alone stand side by side; a piece with no goal in focus is centred and unjoined", () => {
  const two = run({ focus: ["a", "b"] }).rects;
  assert.equal(two["g:a"].y, two["g:b"].y);
  assert.equal(two["g:a"].w, two["g:b"].w);
  const alone = run({ focus: [], pieces: [{ key: "p", goalId: "a" }] });
  assert.equal(Math.round(alone.rects.p.x + alone.rects.p.w / 2), 680);
  assert.deepEqual(alone.links, []);
});

test("only what the answer is about is on the page: the other goals get no place", () => {
  for (const width of [390, 1360]) assert.deepEqual(Object.keys(run({ width, pieces: [{ key: "p", goalId: "a" }] }).rects), ["g:a", "p"]);
});

test("focus finds a goal in any objective, and says when one is gone", () => {
  const item = (id) => ({ goal: { id } });
  const tree = [{ l2s: [item("a")] }, { l2s: [item("b"), item("c")] }];
  const g = arrangedGoals(tree, ["b", "gone"]);
  assert.deepEqual(g.map((f) => [f.id, Boolean(f.item)]), [["b", true], ["gone", false]]);
});

test("under the map's width it is one column: focus, then pieces", () => {
  const r = run({ width: 700, pieces: [{ key: "p", goalId: "a" }] });
  assert.equal(r.mode, "list");
  assert.ok(r.rects["g:a"].y < r.rects.p.y);
});

test("a goal is as tall as what it says, so in one column the piece follows right under it", () => {
  for (const width of [390, 1000]) {
    const r = run({ width, height: 728, pieces: [{ key: "p", goalId: "a" }], heights: { "g:a": 91, p: 260 } });
    assert.equal(r.rects["g:a"].h, 91);
    assert.equal(r.rects.p.y, r.rects["g:a"].y + 91 + 24);
  }
  assert.equal(run({ heights: { "g:a": 187 } }).rects["g:a"].h, 187);
});

test("two goals of different height side by side: the page ends under the taller", () => {
  const r = run({ height: 300, focus: ["a", "b"], heights: { "g:a": 180, "g:b": 400 } });
  assert.ok(r.height >= r.rects["g:b"].y + 400 + 200);
});

test("the line runs straight from the middle of the goal, and stays on a piece that stands elsewhere", () => {
  const heights = { "g:a": 180, p: 300, q: 300 };
  const r = run({ pieces: [{ key: "p", goalId: "a" }, { key: "q", goalId: "a" }], heights });
  const [first, second] = r.links;
  assert.equal(first.y1, r.rects["g:a"].y + 90);
  assert.equal(first.y2, first.y1);
  assert.ok(second.y2 > r.rects.q.y && second.y2 < r.rects.q.y + 300);
});

const NOTES = { left: 272, right: 272 };

test("the middle stays clear of the notes, and is one column only by the window's width", () => {
  for (const [focus, pieces] of [[["a"], [{ key: "p", goalId: "a" }]], [["a", "b"], []], [[], [{ key: "p", goalId: null }]]]) {
    const l = run({ width: 1440, focus, pieces, room: NOTES });
    assert.equal(l.mode, "columns");
    for (const r of Object.values(l.rects)) assert.ok(r.x >= 272 && r.x + r.w <= 1440 - 272);
  }
});

test("a goal stands above its piece where they are too narrow side by side", () => {
  const l = run({ width: 1200, focus: ["a"], pieces: [{ key: "p", goalId: "a" }], room: NOTES });
  assert.equal(l.rects.p.x, l.rects["g:a"].x);
  assert.ok(l.rects.p.y >= l.rects["g:a"].y + l.rects["g:a"].h);
  assert.deepEqual(l.links, []);
});

test("notes on one side only move the middle over", () => {
  const l = run({ width: 1440, focus: ["a"], room: { left: 272, right: 0 } });
  const r = l.rects["g:a"];
  assert.equal(r.x + r.w / 2, 272 + (1440 - 272) / 2);
});
