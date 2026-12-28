import test from "node:test";
import assert from "node:assert/strict";
import { agentNavFor } from "./agent-nav.js";
import { pageName, titled } from "./page-names.js";
import { dockHas, dockMoment, escapeStep, boxSize, foldsByItself, isTucked, scrolledByHand, writing, stillTucked, keepState, logoPlace, logoPress, logoState, piecesPlace } from "./agent-place.js";

const pages = (hub, slots, active) => slots.map((slot) => ({ slot, label: slot, href: `/${hub}/${slot}`, active: slot === active }));
const DEV = ["home", "dashboard", "plan", "evidence", "reviews", "snapshots", "sharedgoals", "settings"];
const MANAGER = ["home", "dashboard", "delegated", "approvals", "tierpolicies", "sharedgoals", "settings"];
const slots = (list) => list.map((p) => p.slot);

test("the dev bar has four everyday pages, two on each side of the box; every other page but Reviews is in the menu", () => {
  const { bar, menu } = agentNavFor(pages("dev", DEV, "plan"), "dev");
  assert.deepEqual(slots(bar), ["dashboard", "plan", "evidence", "snapshots"]);
  // Counted from the box outwards.
  assert.deepEqual(bar.map((p) => [p.side, p.step]), [[-1, 1], [-1, 0], [1, 0], [1, 1]]);
  assert.deepEqual(slots(menu), ["sharedgoals", "settings"]);
  assert.deepEqual(slots(bar.filter((p) => p.active)), ["plan"]);
});

test("every page has one name, whichever hub or tab says it", async () => {
  assert.equal(pageName("dashboard", "dev"), "Overview");
  assert.equal(pageName("dashboard", "manager"), "Team");
  assert.deepEqual(await titled("plan")({ params: Promise.resolve({ hub: "dev" }) }), { title: "Plan" });
});

test("no manager page is lost: Home is the name, the rest is in the bar or the menu", () => {
  const { bar, menu } = agentNavFor(pages("manager", MANAGER), "manager");
  assert.deepEqual(new Set(["home", ...slots(bar), ...slots(menu)]), new Set(MANAGER));
  assert.equal(slots(menu).some((s) => slots(bar).includes(s)), false);
});

test("a page the hub hasn't got leaves no hole", () => {
  assert.deepEqual(slots(agentNavFor(pages("dev", ["home", "plan", "settings"]), "dev").bar), ["plan"]);
});

test("the logo is on the map until it is asked something or the map scrolls away", () => {
  assert.equal(logoPlace({ onHome: true }), "center");
  assert.equal(logoPlace({ onHome: false }), "bar");
  assert.equal(logoPlace({ onHome: true, scrolled: true }), "bar");
  assert.equal(logoPlace({ onHome: true, open: true }), "bar");
  assert.equal(logoPlace({ onHome: true, reading: true }), "bar");
});

test("the logo is a switch between the chat and the map, where there is one", () => {
  const at = (o) => logoPress({ open: false, tucked: false, stays: false, onPage: false, hasMap: true, ...o });
  assert.equal(at({}), "talk");
  assert.equal(at({ open: true }), "map");
  assert.equal(at({ open: true, stays: true }), "map", "notes and pieces go too");
  assert.equal(at({ open: true, stays: true, tucked: true }), "talk", "a box at rest opens first");
  assert.equal(at({ open: true, hasMap: false }), "close");
  assert.equal(at({ open: true, stays: true, hasMap: false }), "talk");
  assert.equal(at({ open: true, onPage: true, hasMap: false }), "talk", "the page is the conversation");
});

test("the box is shut on the map, small on a page, and open while it is used", () => {
  assert.equal(boxSize({ place: "center", open: false }), "shut");
  assert.equal(boxSize({ place: "bar", open: false }), "rest");
  assert.equal(boxSize({ place: "bar", open: true }), "open");
  assert.equal(boxSize({ place: "bar", open: true, tucked: true }), "rest");
  assert.equal(boxSize({ place: "bar", open: true, tucked: true, suggestion: true }), "open", "Undo and Keep stay in reach");
});

test("the logo shows one thing at a time", () => {
  assert.equal(logoState({ page: "rest" }), "rest");
  assert.equal(logoState({ page: "loading" }), "work");
  assert.equal(logoState({ page: "error" }), "error");
  assert.equal(logoState({ page: "error", running: true }), "work");
  assert.equal(logoState({ page: "rest", waiting: true }), "ask");
  assert.equal(logoState({ page: "rest", running: true, listening: true }), "hear");
});

test("pieces go on a page that can be rearranged, else on top of it, else in the dock", () => {
  const at = (over) => piecesPlace({ pieces: true, onPage: false, canRearrange: false, hasPlace: true, ...over });
  assert.equal(at({ canRearrange: true }), "page");
  assert.equal(at({ canRearrange: true, hasPlace: false }), "page");
  assert.equal(at({}), "top");
  assert.equal(at({ hasPlace: false }), "dock");
  assert.equal(at({ pieces: false }), null); // a move carried to Plan leaves the page as it is
  assert.equal(at({ onPage: true }), null);
});

test("on a small window the dock folds once the answer is in, but not over a half-typed question", () => {
  const folds = (over) => foldsByItself({ was: "running", status: "done", small: true, drafting: false, ...over });
  assert.equal(folds({}), true);
  assert.equal(folds({ status: "error" }), true);
  assert.equal(folds({ status: "running" }), false);
  assert.equal(folds({ status: "stopped" }), false, "they stopped it to say something else");
  assert.equal(folds({ small: false }), false);
  assert.equal(folds({ drafting: true }), false);
  assert.equal(folds({ was: undefined }), false, "an old answer after a reload");
});

test("Esc restores the page first and closes the dock second", () => {
  assert.equal(escapeStep({ open: true, showing: true }), "restore");
  assert.equal(escapeStep({ open: true, showing: false }), "close");
  assert.equal(escapeStep({ open: false, showing: false }), null);
});

test("Keep waits for the plan to be read, and for unsaved edits to be settled", () => {
  const move = { actionId: "a1", to: "2026-12-30", from: "2026-12-23", status: "waiting" };
  const line = "Save or cancel your changes first";
  assert.equal(keepState(null, line), null);
  assert.deepEqual(keepState(move, null), { ready: true, saving: false, line: null });
  assert.equal(keepState({ ...move, from: undefined }, null).ready, false);
  assert.deepEqual(keepState(move, line), { ready: false, saving: false, line });
  assert.equal(keepState({ ...move, status: "saving" }, null).saving, true);
});

test("the dock makes way once the page is used, until there is something new to answer", () => {
  const asked = { id: "t1", status: "running" };
  const at = dockMoment(asked);
  const now = (turn, more) => isTucked({ showing: true, tuckedAt: at, now: dockMoment(turn), ...more });
  assert.equal(now(asked), true);
  assert.equal(now({ ...asked, status: "done" }), true, "the answer ending doesn't cover the page again");
  assert.equal(now({ ...asked, status: "waiting" }), false, "it needs a yes or no");
  assert.equal(now({ id: "t2", status: "running" }), false, "a new question");
  assert.equal(now(asked, { showing: false }), false);
  assert.equal(now(asked, { listening: true }), false);
  assert.equal(isTucked({ showing: true, tuckedAt: null, now: at }), false);
});

test("a scroll is the person's only when the page itself didn't change size", () => {
  assert.equal(scrolledByHand(undefined, { top: 40, height: 2000 }), false, "nothing to compare with yet");
  assert.equal(scrolledByHand({ top: 40, height: 2000 }, { top: 90, height: 2000 }), true);
  assert.equal(scrolledByHand({ top: 900, height: 2000 }, { top: 300, height: 1200 }), false, "the page got shorter under it");
  assert.equal(scrolledByHand({ top: 40, height: 2000 }, { top: 40, height: 2000 }), false);
});

test("answering an approval leaves the dock open, though it was tucked before", () => {
  let tuckedAt = dockMoment({ id: "t1", status: "running" });
  const seen = ["running", "waiting", "running", "done"].map((status) => {
    const now = dockMoment({ id: "t1", status });
    tuckedAt = stillTucked(tuckedAt, now);
    return isTucked({ showing: true, tuckedAt, now });
  });
  assert.deepEqual(seen, [true, false, false, false]);
});

test("scrolling doesn't take the field away from someone writing in it", () => {
  assert.equal(writing({ focused: true, draft: "And what about", touch: false }), true);
  assert.equal(writing({ focused: true, draft: "", touch: false }), false, "the field keeps the focus after a question");
  assert.equal(writing({ focused: true, draft: "", touch: true }), true, "the keyboard coming up scrolls the page");
  assert.equal(writing({ focused: false, draft: "And", touch: true }), false);
});

test("with notes on Home the dock stays, and Esc tucks it once the page is back", () => {
  assert.equal(dockHas({ showing: false, notes: true }), true);
  assert.equal(dockHas({ showing: false, notes: false }), false);
  assert.equal(escapeStep({ open: true, showing: true, notes: true }), "restore");
  assert.equal(escapeStep({ open: true, showing: false, notes: true }), "tuck");
  const waiting = { id: "t", status: "waiting" };
  // The note asks for the yes or no, so the dock has no reason to come back for it.
  assert.equal(dockMoment(waiting, true), dockMoment({ id: "t", status: "running" }, true));
});
