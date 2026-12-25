import assert from "node:assert/strict";
import test from "node:test";
import { arrangedGoals, layoutArrangement } from "./arrange-layout.js";

const run = (over) => layoutArrangement({ width: 1360, height: 780, goalIds: ["a", "b", "c", "d", "e"], focus: ["a"], pieces: [], heights: {}, padBottom: 200, ...over });
const apart = (p, q) => p.x + p.w <= q.x || q.x + q.w <= p.x || p.y + p.h <= q.y || q.y + q.h <= p.y;

test("nothing overlaps or leaves the page, for every mix and size", () => {
  for (const width of [1100, 1360, 1920])
    for (const goals of [1, 5, 30])
      for (const focus of [0, 1, 2])
        for (const n of [0, 1, 2, 3, 4]) {
          const goalIds = Array.from({ length: goals }, (_, i) => `g${i}`);
          const pieces = Array.from({ length: n }, (_, i) => ({ key: `p${i}`, goalId: goalIds[0] }));
          const r = run({ width, goalIds, focus: goalIds.slice(0, focus), pieces, heights: { p0: 900 } });
          const all = [...Object.values(r.rects), ...(r.more ? [r.more.rect] : [])];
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

test("goals that don't fit the row are counted", () => {
  const r = run({ goalIds: Array.from({ length: 30 }, (_, i) => `g${i}`), focus: ["g0"] });
  const minis = Object.keys(r.rects).length - 1;
  assert.equal(minis + r.more.count, 29);
  assert.equal(run({}).more, null);
});

test("focus finds a goal in any objective, and says when one is gone", () => {
  const item = (id) => ({ goal: { id } });
  const tree = [{ l2s: [item("a")] }, { l2s: [item("b"), item("c")] }];
  const g = arrangedGoals(tree, ["b", "gone"]);
  assert.deepEqual(g.focus.map((f) => [f.id, Boolean(f.item)]), [["b", true], ["gone", false]]);
  assert.deepEqual(g.others.map((i) => i.goal.id), ["a", "c"]);
});

test("under the map's width it is one column: focus, pieces, the rest", () => {
  const r = run({ width: 700, pieces: [{ key: "p", goalId: "a" }] });
  assert.equal(r.mode, "list");
  assert.ok(r.rects["g:a"].y < r.rects.p.y && r.rects.p.y < r.rects["g:b"].y);
});

test("in one column the goal is short, so what the agent brought shows above the dock", () => {
  const r = layoutArrangement({ width: 390, height: 728, goalIds: ["a"], focus: ["a"], pieces: [{ key: "p", goalId: "a" }], heights: { p: 260 }, padBottom: 200 });
  assert.ok(r.rects.p.y < 280);
});

const NOTES = { left: 272, right: 272 };

test("the middle stays clear of the notes, and is one column only by the window's width", () => {
  for (const [focus, pieces] of [[["a"], [{ key: "p", goalId: "a" }]], [["a", "b"], []], [[], [{ key: "p", goalId: null }]]]) {
    const l = run({ width: 1440, focus, pieces, room: NOTES });
    assert.equal(l.mode, "columns");
    for (const r of [...Object.values(l.rects), l.more?.rect].filter(Boolean)) assert.ok(r.x >= 272 && r.x + r.w <= 1440 - 272);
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
