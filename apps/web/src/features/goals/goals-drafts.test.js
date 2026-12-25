import test from "node:test";
import assert from "node:assert/strict";

import { keepDrafts, stillDrafts, withoutDrafts } from "./goals-drafts.js";
import {
  addL1,
  addL2,
  fetchGoals,
  flushPendingGoalsSave,
  getGoalsState,
  readGoals,
  removeL1,
  resetGoals,
  retryGoalsSave,
  updateL1,
  updateL2,
} from "./goals-store.js";

const l2 = (id, title = "") => ({ id, title });
const l1 = (id, title = "", l2s = []) => ({ id, title, l2s });

test("drafts are left out of what is saved, with everything under a draft objective", () => {
  const tree = [l1("a", "Quality", [l2("a1", "Defects"), l2("a2")]), l1("b", "", [l2("b1", "Titled")])];
  assert.deepEqual(withoutDrafts(tree, ["a2", "b"]), [l1("a", "Quality", [l2("a1", "Defects")])]);
  assert.equal(withoutDrafts(tree, []), tree);
});

test("a title ends a draft; spaces don't count as one", () => {
  const tree = [l1("a", "Quality", [l2("a1", "  ")]), l1("b", "Named")];
  assert.deepEqual(stillDrafts(tree, ["a1", "b", "gone"]), ["a1"]);
});

test("a fresh server tree keeps the drafts being written", () => {
  const local = [l1("a", "Old", [l2("a1", "Defects"), l2("a2")]), l1("b")];
  assert.deepEqual(keepDrafts([l1("a", "New", [l2("a1", "Defects")])], local, ["a2", "b"]), [
    l1("a", "New", [l2("a1", "Defects"), l2("a2")]),
    l1("b"),
  ]);
});

/** A server that answers every PUT with `status()`; records the bodies. */
async function withServer(run) {
  const original = globalThis.fetch;
  const puts = [];
  const server = { puts, status: 200 };
  globalThis.fetch = async (_url, init = {}) => {
    const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    if ((init.method || "GET") === "GET") return json(200, { l1s: [l1("own", "Own")], assigned: [], updatedAt: "2026-09-01T00:00:00.000Z" });
    const body = JSON.parse(init.body);
    puts.push(body);
    return server.status === 200
      ? json(200, { l1s: body.l1s, updatedAt: "2026-09-02T00:00:00.000Z" })
      : json(server.status, { error: { code: "internal_error", message: "boom" } });
  };
  try {
    resetGoals();
    await fetchGoals();
    await run(server);
  } finally {
    globalThis.fetch = original;
    resetGoals();
  }
}

test("a new objective is saved only once it has a title", () =>
  withServer(async ({ puts }) => {
    const id = addL1();
    updateL1(id, { code: "R-1" });
    await flushPendingGoalsSave();
    assert.equal(puts.length, 0, "nothing to save yet");
    assert.equal(getGoalsState().l1s.length, 2, "the editor shows it");
    assert.equal(readGoals().l1s.length, 1, "other pages don't");

    updateL1(id, { title: "Quality" });
    assert.equal(getGoalsState().saveState, "saving");
    await flushPendingGoalsSave();
    assert.deepEqual(puts[0].l1s.map((x) => [x.title, x.code]), [["Own", undefined], ["Quality", "R-1"]]);
    assert.equal(getGoalsState().saveState, "saved");

    updateL1(id, { title: "" });
    await flushPendingGoalsSave();
    assert.equal(puts[1].l1s.length, 2, "clearing a saved title must not delete the objective");
  }));

test("a goal under an untitled objective waits for the objective", () =>
  withServer(async ({ puts }) => {
    const parent = addL1();
    const child = addL2(parent);
    updateL2(parent, child, { title: "Defects under 10%" });
    await flushPendingGoalsSave();
    assert.equal(puts.length, 0);
    updateL1(parent, { title: "Quality" });
    await flushPendingGoalsSave();
    assert.equal(puts[0].l1s[1].l2s[0].title, "Defects under 10%");
  }));

test("removing a draft sends nothing", () =>
  withServer(async ({ puts }) => {
    removeL1(addL1());
    await flushPendingGoalsSave();
    assert.equal(puts.length, 0);
    assert.equal(getGoalsState().l1s.length, 1);
  }));

test("a failed save keeps what was typed, says so, and can be sent again", () =>
  withServer(async (server) => {
    server.status = 500;
    updateL1("own", { title: "Own renamed" });
    await flushPendingGoalsSave();
    assert.equal(getGoalsState().saveState, "failed");
    assert.equal(getGoalsState().l1s[0].title, "Own renamed", "the text is still there");
    server.status = 200;
    await retryGoalsSave();
    assert.equal(getGoalsState().saveState, "saved");
    assert.equal(getGoalsState().error, null);
    assert.equal(server.puts.at(-1).l1s[0].title, "Own renamed");
  }));

test("a failed removal comes back", () =>
  withServer(async (server) => {
    server.status = 500;
    removeL1("own");
    await new Promise((r) => setTimeout(r, 5));
    assert.equal(getGoalsState().l1s.length, 1);
    assert.equal(getGoalsState().saveState, "undone", "nothing left to send again");
  }));
