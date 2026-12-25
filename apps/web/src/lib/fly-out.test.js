import test from "node:test";
import assert from "node:assert/strict";
import { pointAt } from "./fly-out.js";

test("a part meets the logo where it is when the part gets there", () => {
  const path = [{ t: 0, x: 0, y: 100 }, { t: 40, x: 20, y: 200 }, { t: 80, x: 20, y: 300 }];
  assert.deepEqual(pointAt(path, 0), path[0]);
  assert.deepEqual(pointAt(path, 20), { x: 10, y: 150 });
  assert.deepEqual(pointAt(path, 500), path[2], "it has arrived");
  assert.deepEqual(pointAt([{ t: 0, x: 5, y: 6 }], 90), { t: 0, x: 5, y: 6 }, "a logo that stands still");
});
