import test from "node:test";
import assert from "node:assert/strict";
import { mergeNowReadings } from "./now-readings.js";

const r = (cumulative, weekContribution = cumulative) => ({ cadence: "weekly", cadenceWindow: "W01-2026", cumulative, weekContribution });
const specs = { plan: { widget: "COMPOSED" }, prs: { widget: "MERGED_COUNT" }, tix: { widget: "TICKET_CYCLE" }, build: { widget: "BUILD_PASS_RATE" } };

test("a new week gets the readings the capture took", () => {
  const out = mergeNowReadings({ existing: {}, captured: { plan: r(3), prs: r(8) }, specs, hasCodeHost: true });
  assert.deepEqual(Object.keys(out).sort(), ["plan", "prs"]);
  assert.equal(out.prs.cumulative, 8);
});

test("a fresh reading replaces the saved one", () => {
  const out = mergeNowReadings({ existing: { plan: r(2) }, captured: { plan: r(3) }, specs, hasCodeHost: true });
  assert.equal(out.plan.cumulative, 3);
});

test("without a code host, PR goals keep what the week had and are not saved as zero", () => {
  const out = mergeNowReadings({ existing: { prs: r(5) }, captured: { plan: r(3), prs: r(0) }, specs, hasCodeHost: false });
  assert.equal(out.prs.cumulative, 5);
  assert.equal(out.plan.cumulative, 3);
  assert.equal("prs" in mergeNowReadings({ existing: {}, captured: { prs: r(0) }, specs, hasCodeHost: false }), false);
});

test("ticket goals are left alone, and a reading with no number never blanks a saved one", () => {
  const out = mergeNowReadings({
    existing: { tix: r(4), build: r(92) },
    captured: { tix: r(0), build: r(null, null) },
    specs,
    hasCodeHost: true,
  });
  assert.equal(out.tix.cumulative, 4);
  assert.equal(out.build.cumulative, 92);
  assert.equal(mergeNowReadings({ existing: {}, captured: { build: r(null, null) }, specs, hasCodeHost: true }).build.cumulative, null);
});

test("specs may be a Map", () => {
  const out = mergeNowReadings({ existing: {}, captured: { prs: r(0) }, specs: new Map(Object.entries(specs)), hasCodeHost: false });
  assert.deepEqual(out, {});
});
