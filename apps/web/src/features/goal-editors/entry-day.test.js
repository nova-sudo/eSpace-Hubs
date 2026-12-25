import test from "node:test";
import assert from "node:assert/strict";
import { dayEntry, dayLabel, dayOfEntry, todayDay, tsAfter } from "./entry-day.js";

const now = new Date(2026, 11, 25, 15, 0).getTime();

test("a past day is filed inside that day, not under today", () => {
  const e = dayEntry("2026-10-06", { now });
  assert.equal(e.value, "2026-10-06T00:00:00.000Z");
  assert.equal(new Date(e.ts).toISOString(), "2026-10-06T12:00:00.000Z");
});

test("today is filed now", () => {
  assert.equal(dayEntry(todayDay(now), { now }).ts, now);
});

test("future and unreal dates are refused", () => {
  assert.match(dayEntry("2026-12-26", { now }).error, /hasn't happened/);
  assert.match(dayEntry("2026-02-31", { now }).error, /Pick a date/);
  assert.match(dayEntry("", { now }).error, /Pick a date/);
});

test("two entries for one day keep different stamps", () => {
  const a = dayEntry("2026-10-06", { now });
  const b = dayEntry("2026-10-06", { now, taken: [a.ts] });
  const c = dayEntry("2026-10-06", { now, taken: [a.ts, b.ts] });
  assert.equal(new Set([a.ts, b.ts, c.ts]).size, 3);
  assert.equal(new Date(c.ts).toISOString().slice(0, 10), "2026-10-06");
});

test("a period's form takes only days in that period", () => {
  const range = { now, min: "2026-12-13", max: "2026-12-19" };
  assert.match(dayEntry("2026-12-12", range).error, /outside/);
  assert.match(dayEntry("2026-12-20", range).error, /outside/);
  assert.equal(new Date(dayEntry("2026-12-19", range).ts).toISOString().slice(0, 10), "2026-12-19");
});

test("an older entry reads by its date value, or by its stamp when it has none", () => {
  const ts = Date.parse("2026-12-20T09:00:00Z");
  assert.equal(dayOfEntry({ ts, value: "2026-10-06T00:00:00.000Z" }), "2026-10-06");
  assert.equal(dayOfEntry({ ts, value: "2026-10-06" }), "2026-10-06");
  assert.equal(dayOfEntry({ ts, value: true }), "2026-12-20");
  assert.equal(dayLabel("2026-10-06"), "Oct 6, 2026");
});

test("a new version is always filed after the one it replaces", () => {
  assert.equal(tsAfter(100, { ts: 250 }), 251);
  assert.equal(tsAfter(100, { ts: 100 }), 101);
  assert.equal(tsAfter(300, { ts: 250 }), 300);
  assert.equal(tsAfter(300, null), 300);
});
