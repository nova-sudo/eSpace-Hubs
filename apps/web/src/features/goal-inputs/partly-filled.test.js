import test from "node:test";
import assert from "node:assert/strict";
import { buildCycleWindows } from "@espace-devhub/shared/goal-specs";
import { partlyFilled, partlyFilledWindows } from "./partly-filled.js";

const NOW = Date.UTC(2026, 11, 25, 12);
const w = { key: "2026-12", start: Date.UTC(2026, 11, 1), end: Date.UTC(2027, 0, 1), state: "filled" };
const list = (...done) => ({ ts: NOW, value: { periodKey: "2026-12", items: done.map((d) => ({ done: d })) } });

test("a recurring checklist counts its ticked items", () => {
  const spec = { widget: "RECURRING_MILESTONE" };
  assert.deepEqual(partlyFilled(spec, [list(true, false, false)], w, 11), { done: 1, total: 3, unit: "items" });
  assert.equal(partlyFilled(spec, [list(true, false), list(true, true)], w, 11), null, "the last save wins");
  assert.equal(partlyFilled(spec, [], w, 11), null);
});

test("a plan's period counts the fields its owner has to fill", () => {
  const spec = {
    widget: "COMPOSED",
    composed: { cadence: "monthly" },
    fields: [
      { id: "a", kind: "checkbox" },
      { id: "b", kind: "text" },
      { id: "c", kind: "text", optional: true },
      { id: "d", kind: "counter", source: { provider: "github" } },
    ],
  };
  const save = (values) => ({ ts: NOW, value: { periodKey: "2026-12", values } });
  assert.deepEqual(partlyFilled(spec, [save({ a: true })], w, 11), { done: 1, total: 2, unit: "fields" });
  assert.deepEqual(partlyFilled(spec, [save({ a: false, b: "x" })], w, 11), { done: 1, total: 2, unit: "fields" });
  assert.equal(partlyFilled(spec, [save({ a: true, b: "x" })], w, 11), null);
  const other = { ts: NOW, value: { periodKey: "2026-09", values: { a: true, b: "x" } } };
  assert.deepEqual(partlyFilled(spec, [other], w, 11), { done: 0, total: 2, unit: "fields" }, "another month's record saved in this one");
  const cycle = buildCycleWindows({ entries: [save({ a: true })], cadence: "monthly", now: NOW });
  assert.deepEqual([...partlyFilledWindows(spec, [save({ a: true })], cycle).keys()], ["2026-12"]);
});

test("a kind without parts is never partly filled", () => {
  assert.equal(partlyFilled({ widget: "FREE_TEXT" }, [{ ts: NOW, value: "x" }], w, 11), null);
});
