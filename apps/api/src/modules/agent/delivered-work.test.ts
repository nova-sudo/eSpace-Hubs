import assert from "node:assert/strict";
import test from "node:test";
import { ObjectId } from "mongodb";
import type { GoalDeliverables } from "../manager/deliverables-data.js";
import { deliveredWork } from "./delivered-work.js";

const omar = { _id: new ObjectId("64b000000000000000000001"), displayName: "Omar" };
const goal = (id: string, files: number, over: object = {}): GoalDeliverables =>
  ({
    goal: { id, code: id, title: `Goal ${id}`, objective: "Grow" },
    periods: [
      { key: "w2", label: "W2", title: "Report", dueOn: "2026-12-05", state: "missing", late: false, files: [], summary: null },
      { key: "w1", label: "W1", title: "Trial", dueOn: "2026-11-28", state: "delivered", late: true, summary: "Done", files: Array.from({ length: files }, (_, i) => ({ id: `f${i}`, name: `log${i}.pdf` })) },
    ],
    otherFiles: [],
    counts: { delivered: 1, started: 0, missing: 1, late: 1, files },
    ...over,
  }) as unknown as GoalDeliverables;
const empty = (id: string) => goal(id, 0, { periods: [], counts: { delivered: 0, started: 0, missing: 0, late: 0, files: 0 } });

test("each goal with something in it gets a part, the one with most files first", () => {
  const out = deliveredWork(omar, [empty("ci"), goal("a", 1), goal("b", 2)]);
  assert.ok(typeof out !== "string");
  assert.deepEqual(out.blocks, ["b", "a"].map((id) => ({ type: "deliverables", userId: omar._id.toHexString(), goalId: id, goalTitle: `Goal ${id}` })));
  assert.match(out.words, /W1 Trial, due 2026-11-28: late\. log0\.pdf \(file f0\), log1\.pdf \(file f1\)/);
  assert.match(out.words, /W2 Report, due 2026-12-05: missing/);
  assert.match(out.words, /Nothing handed in for 1 other goal\./);
});

test("nothing handed in is said, not drawn", () => {
  assert.equal(deliveredWork(omar, [empty("a")]), "Omar hasn't handed in anything for this goal.");
  assert.equal(deliveredWork(omar, [empty("a"), empty("b")]), "Omar hasn't handed in anything for any goal.");
});
