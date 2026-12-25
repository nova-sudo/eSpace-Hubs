import test from "node:test";
import assert from "node:assert/strict";
import { goalSignature, goalsToRefresh, markRefreshed } from "./tracker-refresh-plan.js";

const item = (id, signature) => ({ goal: { id }, signature });
const ids = (list) => list.map((it) => it.goal.id);

test("every goal once a day, then only what changed", () => {
  const items = [item("a", "1"), item("b", "1")];
  assert.deepEqual(ids(goalsToRefresh({ items, day: "mon", seen: null })), ["a", "b"]);
  const seen = markRefreshed({ items, day: "mon", seen: null });
  assert.deepEqual(goalsToRefresh({ items, day: "mon", seen }), []);
  const logged = [item("a", "2"), item("b", "1")];
  assert.deepEqual(ids(goalsToRefresh({ items: logged, day: "mon", seen })), ["a"]);
  assert.deepEqual(ids(goalsToRefresh({ items, day: "tue", seen })), ["a", "b"]);
});

test("refreshing one goal keeps what is known of the others", () => {
  const seen = markRefreshed({ items: [item("a", "1"), item("b", "1")], day: "mon", seen: null });
  assert.deepEqual(markRefreshed({ items: [item("a", "2")], day: "mon", seen }).goals, { a: "2", b: "1" });
  assert.deepEqual(markRefreshed({ items: [item("a", "2")], day: "tue", seen }).goals, { a: "2" });
});

test("a new entry or an edited tracker changes the signature", () => {
  const spec = { widget: "COUNTER" };
  const one = goalSignature(spec, [{ ts: 1 }]);
  assert.notEqual(one, goalSignature(spec, []));
  assert.notEqual(one, goalSignature(spec, [{ ts: 2 }]));
  assert.notEqual(one, goalSignature({ ...spec, tiers: { achieved: "5" } }, [{ ts: 1 }]));
  assert.equal(one, goalSignature(spec, [{ ts: 1 }]));
});
