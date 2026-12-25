import assert from "node:assert/strict";
import test from "node:test";
import { applyMove, keepMove, movedLine, notMovedLine, pieceDates, withMove } from "./move-action.js";

const page = (over = {}) => ({ status: "active", version: "v2", goals: [{ goalId: "g1", title: "Restore", tier: "achieved", actions: [
  { id: "a1", title: "Write the runbook", due: "2026-11-26", done: false, ...over }, { id: "a2", title: "Run a drill", due: "2026-12-10", done: false }] }] });
const move = { actionId: "a1", from: "2026-11-26", to: "2026-12-03" };

test("a move changes one date and is based on the latest version", () => {
  const r = applyMove(page(), move);
  assert.equal(r.baseVersion, "v2");
  assert.deepEqual(r.goals[0].actions.map((a) => a.due), ["2026-12-03", "2026-12-10"]);
  assert.deepEqual(r.goals[0].actions.map((a) => a.id), ["a1", "a2"]);
});

test("a move stops when its action changed meanwhile", () => {
  assert.deepEqual(applyMove(page({ due: "2026-12-01" }), move), { ok: false, reason: "changed", due: "2026-12-01" });
  assert.equal(applyMove(page({ done: true }), move).reason, "done");
  assert.equal(applyMove({ ...page(), goals: [] }, move).reason, "gone");
  assert.equal(applyMove({ ...page(), status: "draft" }, move).ok, false);
});

test("an action with no date can be moved", () => {
  assert.equal(applyMove(page({ due: null }), { ...move, from: null }).ok, true);
  assert.equal(movedLine(null, "2026-11-24"), "Had no date");
  assert.equal(movedLine("2026-11-26", "2026-11-24"), "Moved from Nov 26");
});

test("Keep saves once, and never over a change", async () => {
  const load = async () => ({ ok: true, data: page() });
  let sent;
  const kept = await keepMove(move, { load, save: async (goals, v) => { sent = v; return { ok: true, data: { version: "v3" } }; } });
  assert.deepEqual([kept.status, sent], ["kept", "v2"]);
  const never = async () => assert.fail("must not save");
  const changed = await keepMove(move, { load: async () => ({ ok: true, data: page({ due: "2026-12-01" }) }), save: never });
  assert.deepEqual([changed.status, changed.line], ["changed", "Your plan changed since I looked. This action is now due Dec 1."]);
  const refused = await keepMove(move, { load, save: async () => ({ ok: false, error: { code: "plan_changed" } }) });
  assert.equal(refused.status, "changed");
  const down = await keepMove(move, { load, save: async () => ({ ok: false, error: { code: "network", message: "Offline" } }) });
  assert.equal(down.status, "failed");
  assert.equal((await keepMove(move, { load: async () => ({ ok: false, error: { message: "Offline" } }), save: never })).status, "failed");
});

test("the piece shows three dates: now, suggested and the nearest other", () => {
  const days = pieceDates(page().goals, { actionId: "a1", to: "2026-12-03" });
  assert.deepEqual(days.map((d) => d.day), ["2026-11-26", "2026-12-03", "2026-12-10"]);
  assert.deepEqual(days.map((d) => d.actions.some((a) => a.moving)), [false, true, false]);
  assert.equal(pieceDates(page().goals, { actionId: "a1" })[0].actions[0].moving, false);
});

test("the plan page shows a carried move at its new date", () => {
  assert.equal(withMove(page().goals, move)[0].actions[0].due, "2026-12-03");
  assert.equal(withMove(page().goals, null)[0].actions[0].due, "2026-11-26");
});

test("every refusal says why, and a second look at a refused save names today's date", async () => {
  const never = async () => assert.fail("must not save");
  const at = async (data) => (await keepMove(move, { load: async () => ({ ok: true, data }), save: never })).line;
  assert.equal(await at(page({ done: true })), "This action is already done, so I left it.");
  assert.equal(await at({ ...page(), goals: [] }), "This action isn't in your plan any more.");
  assert.equal(await at(page({ due: null })), "Your plan changed since I looked. This action has no date now.");
  let reads = 0;
  const load = async () => ({ ok: true, data: page(reads++ ? { due: "2026-12-01" } : {}) });
  const r = await keepMove(move, { load, save: async () => ({ ok: false, error: { code: "plan_changed" } }) });
  assert.equal(r.line, "Your plan changed since I looked. This action is now due Dec 1.");
});

test("a date picked on the card follows the same rules, and can be taken away", async () => {
  let sent;
  const load = async () => ({ ok: true, data: page() });
  const save = async (goals) => { sent = goals; return { ok: true, data: {} }; };
  assert.equal((await keepMove({ ...move, to: null }, { load, save })).status, "kept");
  assert.equal(sent[0].actions[0].due, null);
  const line = async (over) => notMovedLine(await keepMove(move, { load: async () => ({ ok: true, data: page(over) }), save }), "2026-11-24");
  assert.match(await line({ due: "2026-12-01" }), /now due Dec 1/);
  assert.match(await line({ due: null }), /date was removed/);
  assert.match(await line({ done: true }), /marked done/);
  assert.match(notMovedLine(await keepMove(move, { load: async () => ({ ok: false }), save }), "2026-11-24"), /Couldn't save/);
  assert.match(notMovedLine(await keepMove(move, { load, save: async () => ({ ok: false, error: { code: "plan_changed" } }) }), "2026-11-24"), /nothing was saved/);
});

test("done actions and undated ones don't take a column", () => {
  const goals = [{ goalId: "g1", title: "G", actions: [
    { id: "a", title: "A", due: "2026-12-01", done: false }, { id: "b", title: "B", due: "2026-12-02", done: true }, { id: "c", title: "C", due: null, done: false }] }];
  assert.deepEqual(pieceDates(goals, { actionId: "a" }).map((d) => d.day), ["2026-12-01"]);
});
