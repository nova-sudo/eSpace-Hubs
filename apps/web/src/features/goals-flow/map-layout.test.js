import test from "node:test";
import assert from "node:assert/strict";
import { MAP_MIN_WIDTH, dealSides, elbow, layoutGoalsMap, mapColumns, rootStart } from "./map-layout.js";

const tree = (...counts) =>
  counts.map((n, i) => ({ id: `o${i}`, goalIds: Array.from({ length: n }, (_, k) => `g${i}-${k}`) }));

const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

const SHAPES = [[1], [1, 2, 1, 1], [6], [0, 0, 0], [3, 1, 6, 2, 4, 1, 5, 6], [6, 6, 6, 6, 6, 6, 6, 6], [1, 0, 2]];

test("no two cards overlap, whatever the tree and the stage", () => {
  for (const counts of SHAPES) {
    for (const [width, height] of [[MAP_MIN_WIDTH, 560], [1280, 776], [1920, 960], [2560, 1300]]) {
      const { cards } = layoutGoalsMap({ objectives: tree(...counts), width, height });
      assert.equal(cards.length, counts.reduce((a, n) => a + 1 + n, 0));
      for (let i = 0; i < cards.length; i += 1) {
        for (let j = i + 1; j < cards.length; j += 1) {
          assert.ok(!overlap(cards[i], cards[j]), `${counts} @${width}: ${cards[i].key} over ${cards[j].key}`);
        }
      }
    }
  }
});

test("cards stay on the stage and out of the clear centre", () => {
  for (const counts of SHAPES) {
    for (const width of [MAP_MIN_WIDTH, 1280, 1920]) {
      const map = layoutGoalsMap({ objectives: tree(...counts), width, height: 700 });
      for (const c of map.cards) {
        assert.ok(c.x >= 0 && c.x + c.w <= width, `${c.key} leaves the stage at ${width}`);
        assert.ok(c.y >= 0 && c.y + c.h <= map.height);
        const near = c.side === "left" ? width / 2 - (c.x + c.w) : c.x - width / 2;
        assert.ok(near >= 100, `${c.key} is ${near}px from the logo's middle`);
      }
    }
  }
});

test("four even objectives fill the corners in reading order", () => {
  const sides = dealSides(tree(1, 1, 1, 1));
  assert.deepEqual(sides.left.map((o) => o.id), ["o0", "o2"]);
  assert.deepEqual(sides.right.map((o) => o.id), ["o1", "o3"]);
});

test("a map that fits keeps the stage's height; one that doesn't goes compact, then grows", () => {
  const small = layoutGoalsMap({ objectives: tree(1, 2, 1, 1), width: 1280, height: 776 });
  assert.equal(small.height, 776);
  assert.equal(small.compact, false);
  const big = layoutGoalsMap({ objectives: tree(6, 6, 6, 6), width: 1280, height: 776 });
  assert.equal(big.compact, true);
  assert.ok(big.height > 776);
});

test("every goal hangs off its own objective and every objective off the logo", () => {
  const { links } = layoutGoalsMap({ objectives: tree(2, 1), width: 1280, height: 776 });
  assert.deepEqual(links.map((l) => l.key), ["root:o0", "goal:g0-0", "goal:g0-1", "root:o1", "goal:g1-0"]);
});

test("larger text gets taller cards that still don't overlap", () => {
  const at = (grow) => layoutGoalsMap({ objectives: tree(3, 2, 4), width: 1280, height: 700, grow });
  const [plain, large] = [at(0), at(40)];
  assert.equal(large.compact, true);
  assert.equal(large.cards[1].h, layoutGoalsMap({ objectives: tree(9, 9), width: 1280, height: 700 }).cards[1].h + 40);
  assert.ok(large.height > plain.height);
  for (const a of large.cards) for (const b of large.cards) assert.ok(a === b || !overlap(a, b));
});

test("a narrow stage gets the list", () => {
  assert.equal(layoutGoalsMap({ objectives: tree(1), width: MAP_MIN_WIDTH - 1, height: 700 }).mode, "list");
  assert.equal(layoutGoalsMap({ objectives: tree(1), width: undefined, height: 700 }).mode, "list");
});

test("columns are mirrored around the logo", () => {
  const c = mapColumns(1280);
  assert.equal(Math.round(640 - (c.left.objective + c.objectiveW)), Math.round(c.right.objective - 640));
  assert.equal(Math.round(640 - (c.left.goal + c.goalW)), Math.round(c.right.goal - 640));
});

test("a root link starts on the side and half of the logo it goes to", () => {
  assert.deepEqual(rootStart({ side: "left", y2: 10 }, { x: 100, y: 100 }), { x: 40, y: 86 });
  assert.deepEqual(rootStart({ side: "right", y2: 300 }, { x: 100, y: 100 }), { x: 160, y: 114 });
  assert.equal(elbow(0, 0, 10, 20), "M0 0 C 5 0 5 20 10 20");
});

test("notes fold a side's goals into their objective, and nothing else moves", () => {
  const o = { objectives: tree(1, 2, 1, 1), width: 1500, height: 856 };
  const open = layoutGoalsMap(o);
  const map = layoutGoalsMap({ ...o, folded: { left: true } });
  const plain = (c) => ({ ...c, folded: undefined });
  assert.deepEqual(map.cards.map(plain), open.cards.map(plain));
  for (const c of map.cards) assert.equal(Boolean(c.folded), c.kind === "goal" && c.side === "left", c.key);
});

test("an objective on its own keeps its goals in sight beside notes", () => {
  const o = { objectives: tree(3), width: 1500, height: 856 };
  const goals = (folded) => layoutGoalsMap({ ...o, folded }).cards.filter((c) => c.kind === "goal");
  assert.ok(goals({ left: true }).every((c) => c.side === "right" && !c.folded));
  const cols = mapColumns(1500);
  assert.ok(goals({ left: true, right: true }).every((c) => c.x === cols.right.objective && !c.folded));
});

test("the rows are as far from the logo above it as below", () => {
  const { cards, height } = layoutGoalsMap({ objectives: tree(1, 1, 1, 1), width: 1500, height: 856 });
  const top = Math.min(...cards.map((c) => c.y));
  const bottom = Math.max(...cards.map((c) => c.y + c.h));
  assert.ok(Math.abs(top - (height - bottom)) <= 1, `${top} above, ${height - bottom} below`);
});
