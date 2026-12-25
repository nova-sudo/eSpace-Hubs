import test from "node:test";
import assert from "node:assert/strict";
import { menuKey } from "./menu-keys.js";

test("arrows wrap at both ends", () => {
  assert.equal(menuKey("ArrowDown", 0, 3), 1);
  assert.equal(menuKey("ArrowDown", 2, 3), 0);
  assert.equal(menuKey("ArrowUp", 0, 3), 2);
  assert.equal(menuKey("ArrowDown", -1, 3), 0);
  assert.equal(menuKey("ArrowUp", -1, 3), 2);
});

test("Home, End, Escape, Tab, and everything else", () => {
  assert.equal(menuKey("Home", 2, 3), 0);
  assert.equal(menuKey("End", 0, 3), 2);
  assert.equal(menuKey("Escape", 1, 3), "close");
  assert.equal(menuKey("Tab", 1, 3), "close");
  assert.equal(menuKey("a", 1, 3), null);
});
