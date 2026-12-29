import assert from "node:assert/strict";
import test from "node:test";
import { landsAt, levelReached, paceNeeded, paceSoFar, pacesLeft } from "./what-if.js";

const now = Date.UTC(2026, 9, 1);
const end = now + 70 * 86_400_000;

test("a pace lands where it adds up to", () => {
  assert.equal(pacesLeft({ now, end, every: "week" }), 10);
  assert.equal(landsAt({ have: 4, per: 2, now, end, every: "week" }), 24);
  assert.equal(landsAt({ have: 4, per: 2, now: end + 1, end, every: "week" }), 4);
});

test("the pace a level takes really reaches it", () => {
  const per = paceNeeded({ have: 4, need: 11, now, end, every: "week" });
  assert.equal(per, 0.7);
  for (const need of [5, 6.3, 12, 17]) {
    assert.ok(landsAt({ have: 4, per: paceNeeded({ have: 4, need, now, end, every: "week" }), now, end, every: "week" }) >= need);
  }
  assert.equal(paceNeeded({ have: 4, need: 3, now, end, every: "week" }), 0);
  assert.equal(paceNeeded({ have: 4, need: 5, now: end, end, every: "week" }), null);
});

test("levels go by the total, and the other way round for a limit", () => {
  const up = [{ name: "Achieved", value: 6 }, { name: "Role model", value: 12 }];
  assert.equal(levelReached(5, up), null);
  assert.equal(levelReached(12, up).name, "Role model");
  const down = [{ name: "Achieved", value: 120 }, { name: "Role model", value: 30 }];
  assert.equal(levelReached(100, down, true).name, "Achieved");
  assert.equal(levelReached(130, down, true), null);
  assert.equal(paceSoFar({ have: 10, start: now - 35 * 86_400_000, now, every: "week" }), 2);
});
