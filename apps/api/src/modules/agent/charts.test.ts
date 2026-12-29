import assert from "node:assert/strict";
import { test } from "node:test";
import type { RawEntry, SnapshotView } from "../mcp/data.js";
import { appTools } from "./app-tools.js";
import { chartWords, deliveryChart, goalChart, type ChartBlock } from "./charts.js";

const NOW = Date.parse("2026-12-25T10:00:00Z");
let n = 0;
const at = (d: string, value: unknown): RawEntry => ({ id: String(n++), ts: Date.parse(`${d}T12:00:00Z`), value, note: null, source: "manual" });
const draw = (spec: Record<string, unknown>, entries: RawEntry[], measure: "progress" | "per_period" = "progress") =>
  goalChart({ spec, entries, saved: null, now: NOW, measure });
const block = (c: ChartBlock | string) => {
  assert.ok(typeof c !== "string", String(c));
  return c;
};
const values = (c: ChartBlock) => c.points.map((p) => p.value);

test("a whole-cycle count adds up to its target line, whatever happened in between", () => {
  const spec = { widget: "COUNTER", manual: { unit: "sessions", target: { op: ">=", value: 6 } } };
  const entries = [at("2026-12-03", 2), at("2026-09-05", 1)];
  const c = block(draw(spec, entries));
  assert.deepEqual(values(c), [1, 1, 1, 3]);
  assert.deepEqual([c.current, c.target], [{ text: "3 sessions", at: "Dec" }, { value: 6, text: "Target 6 sessions" }]);

  const each = block(draw(spec, entries, "per_period"));
  assert.deepEqual(values(each), [1, null, null, 2], "a month without an entry is a gap, not a zero");
  assert.equal(each.target, null);
  assert.match(each.note!, /Target 6 sessions is for the whole cycle/);
});

test("a rating is its value in each period, against its target", () => {
  const c = block(draw({ widget: "SCALE", manual: { target: { op: ">=", value: 4 } } }, [at("2026-12-20", 4), at("2026-10-03", 3)]));
  assert.deepEqual(values(c), [3, null, 4]);
  assert.equal(c.target!.value, 4);
});

test("downtime adds up inside the target's own stretch, with the limit as the line", () => {
  const spec = { widget: "INCIDENT_LOG", manual: { target: { op: "<=", value: 120, unit: "minutes" } } };
  const c = block(draw(spec, [at("2026-12-10", { severity: "P1", downtime: 95 }), at("2026-10-02", { severity: "P2", downtime: 30 })]));
  assert.deepEqual(values(c), [30, 30, 125]);
  assert.equal(c.target!.text, "Limit 120 minutes");
});

test("saved weeks leave missing weeks and unmeasured ones empty", () => {
  const saved = { weeks: [{ week: "W51-2026", value: 90, text: "90%" }, { week: "W48-2026", value: 84, text: "84%" }], note: null };
  const c = block(goalChart({ spec: { widget: "BUILD_PASS_RATE", source: { target: { op: ">=", value: 90 } } }, entries: [], saved: saved as never, now: NOW, measure: "progress" }));
  assert.deepEqual(c.points, [{ label: "W48", value: 84 }, { label: "W49", value: null }, { label: "W50", value: null }, { label: "W51", value: 90 }]);

  const week = (w: string, merged: number, partial = false) => ({ week: w, partial, metrics: { merged } }) as unknown as SnapshotView;
  assert.deepEqual(values(block(deliveryChart("merged_prs", [week("W51-2026", 3), week("W50-2026", 0, true), week("W49-2026", 0)]))), [0, null, 3]);
  assert.match(chartWords(block(deliveryChart("merged_prs", [week("W51-2026", 3), week("W49-2026", 1)]))), /W50: nothing saved/);
});

test("too little to draw is said in words", () => {
  assert.match(draw({ widget: "COUNTER", manual: {} }, [at("2026-12-03", 2)]) as string, /Only one period/);
  assert.match(draw({ widget: "COUNTER", manual: {} }, []) as string, /Nothing is logged/);
  assert.match(goalChart({ spec: null, entries: [], saved: null, now: NOW, measure: "progress" }) as string, /no tracker/);
});

test("the agent picks how a chart is drawn, from the forms there are", () => {
  const tools = new Map(appTools("dev").map((t) => [t.name, t]));
  const ask = (form: string) => tools.get("show_chart")!.schema.safeParse({ measure: "merged_prs", form }).success;
  assert.deepEqual(["line", "area", "columns", "rows", "pie"].map(ask), [true, true, true, true, false]);
  const part = tools.get("show_view")!.schema.safeParse({ title: "T", blocks: [{ type: "chart", measure: "merged_prs", form: "line" }] });
  assert.equal((part.data as { blocks: Array<{ form: string }> }).blocks[0]!.form, "line");
  const c = block(draw({ widget: "COUNTER", manual: {} }, [at("2026-12-03", 2), at("2026-11-03", 1)]));
  assert.match(chartWords({ ...c, form: "line" }), /drawn as a line/);
  assert.match(chartWords(c), /drawn as columns/);
});

test("the model can't type a chart's numbers", () => {
  const tools = new Map(appTools("dev").map((t) => [t.name, t]));
  const view = (b: object) => tools.get("show_view")!.schema.safeParse({ title: "T", blocks: [b] }).success;
  assert.equal(view({ type: "chart", title: "Merged", points: [{ label: "Jan", value: 1 }, { label: "Feb", value: 2 }] }), false);
  assert.equal(view({ type: "bars", title: "Merged", items: [{ label: "Jan", value: 1 }, { label: "Feb", value: 2 }] }), false);
  const ask = (a: object) => tools.get("show_chart")!.schema.safeParse(a).success;
  assert.deepEqual([ask({ measure: "progress", goal_ids: ["g"] }), ask({ measure: "progress" }), ask({ measure: "merged_prs" }), ask({ measure: "merged_prs", goal_ids: ["g"] })], [true, false, true, false]);
});
