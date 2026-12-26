import assert from "node:assert/strict";
import test from "node:test";
import { NOTE_H, notesLayout } from "./notes-layout.js";

const ids = (n) => Array.from({ length: n }, (_, i) => `n${i + 1}`);
const at = (n, o = {}) => notesLayout({ ids: ids(n), heights: {}, picked: null, width: 1440, height: 828, min: 640, ...o });
const side = (l, n) => ids(n).map((id) => (l.rects[id].x === 24 ? "L" : "R")).join("");

test("the left side fills before the right", () => {
  assert.equal(at(0).mode, "none");
  assert.deepEqual([1, 3, 4, 6].map((n) => side(at(n), n)), ["L", "LLL", "LLLR", "LLLRRR"]);
  const l = at(6);
  assert.ok(l.rects.n1.y < l.rects.n2.y && l.rects.n4.y === l.rects.n1.y);
});

test("past six the newest three stay right and the rest pile up left, oldest at the back", () => {
  const l = at(8);
  assert.equal(side(l, 8), "LLLLLRRR");
  assert.ok(l.rects.n1.z < l.rects.n5.z);
});

test("the middle gets what is left, and the right side is only taken when used", () => {
  assert.deepEqual([0, 3, 4].map((n) => at(n).room), [{ left: 0, right: 0 }, { left: 272, right: 0 }, { left: 272, right: 272 }]);
});

test("both sides are given or none, so the middle stays in the middle", () => {
  assert.equal(at(1, { min: 1100 }).mode, "strip");
  assert.equal(side(at(5, { min: 1100, width: 1700 }), 5), "LLLRR");
  assert.equal(at(5, { width: 1199 }).mode, "strip");
});

test("a page's own column can take the notes", () => {
  const { rects } = at(4, { column: { margin: 51, w: 285 } });
  assert.deepEqual([rects.n1.x, rects.n1.w, rects.n4.x + rects.n4.w], [51, 285, 1440 - 51]);
});

test("every note stays on the page and the picked one is in front, whole", () => {
  for (const n of [1, 6, 7, 20]) for (const height of [420, 828]) {
    const l = at(n, { height, picked: "n1", heights: { n1: Math.round(height * 0.4) } });
    for (const id of ids(n)) {
      const h = id === "n1" ? Math.round(height * 0.4) : NOTE_H;
      assert.ok(l.rects[id].y >= 0 && l.rects[id].y + h <= height, `${id} of ${n} at ${height}`);
      if (id !== "n1") assert.ok(l.rects.n1.z > l.rects[id].z);
    }
  }
});

test("notes that fit don't overlap, whichever is picked", () => {
  const l = at(3, { picked: "n2", heights: { n2: 330 } });
  assert.ok(l.rects.n1.y + NOTE_H < l.rects.n2.y && l.rects.n2.y + 330 < l.rects.n3.y);
});

test("whichever note is picked, every other one still shows enough to point at", () => {
  for (const n of [8, 12, 20]) for (const height of [628, 828]) for (const picked of ids(n)) {
    const tall = Math.round(height * 0.4);
    const l = at(n, { height, picked, heights: { [picked]: tall } });
    const box = (id) => ({ ...l.rects[id], h: id === picked ? tall : NOTE_H });
    for (const id of ids(n)) {
      const me = box(id);
      let seen = 0;
      const over = ids(n).map(box).filter((b) => b.x === me.x && b.z > me.z);
      for (let y = Math.ceil(me.y); y < me.y + me.h; y++) if (!over.some((b) => y >= b.y && y < b.y + b.h)) seen++;
      assert.ok(seen >= 8, `${id} shows ${seen}px with ${picked} of ${n} picked at ${height}`);
    }
  }
});
