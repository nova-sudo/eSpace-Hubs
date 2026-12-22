import assert from "node:assert/strict";
import test from "node:test";
import { leaveThen, setLeaveGuard } from "./leave-guard.js";

test("without a guard, leaving happens at once", () => {
  let left = 0;
  leaveThen(() => { left += 1; });
  assert.equal(left, 1);
});

test("a guard decides when to leave, until it is removed", () => {
  let left = 0;
  let asked = null;
  const remove = setLeaveGuard((go) => { asked = go; });
  leaveThen(() => { left += 1; });
  assert.equal(left, 0);
  asked();
  assert.equal(left, 1);
  remove();
  leaveThen(() => { left += 1; });
  assert.equal(left, 2);
});

test("removing an old guard leaves a newer one in place", () => {
  const removeOld = setLeaveGuard(() => {});
  let asked = 0;
  const removeNew = setLeaveGuard(() => { asked += 1; });
  removeOld();
  leaveThen(() => {});
  assert.equal(asked, 1);
  removeNew();
});

test("a caller hears that the question is coming, so it can close its menu", () => {
  let closed = 0;
  leaveThen(() => {}, () => { closed += 1; });
  assert.equal(closed, 0);
  const remove = setLeaveGuard(() => {});
  leaveThen(() => {}, () => { closed += 1; });
  assert.equal(closed, 1);
  remove();
});
