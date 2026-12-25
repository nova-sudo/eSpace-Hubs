import test from "node:test";
import assert from "node:assert/strict";
import { boxTone, quickAnswer, restLabel, savedEntry } from "./box-state.js";

test("the box has one colour, for what matters most now", () => {
  assert.equal(boxTone({}), "rest");
  assert.equal(boxTone({ open: true }), "ask");
  assert.equal(boxTone({ open: true, mode: "log" }), "log");
  assert.equal(boxTone({ status: "running" }), "work");
  assert.equal(boxTone({ open: true, status: "waiting" }), "yes");
  assert.equal(boxTone({ suggestion: true }), "yes");
  assert.equal(boxTone({ open: true, saved: true, status: "done" }), "saved");
  assert.equal(boxTone({ status: "error" }), "fail");
  assert.equal(boxTone({ listening: true, status: "running" }), "hear");
});

test("news never replaces a half-typed message", () => {
  assert.equal(boxTone({ open: true, drafting: true, status: "error", mode: "log" }), "log");
  assert.equal(boxTone({ open: true, drafting: true, status: "waiting" }), "ask");
  assert.equal(boxTone({ open: false, drafting: true, status: "error" }), "fail", "shut, the draft is out of sight");
});

test("the small box says what it waits for", () => {
  assert.equal(restLabel("rest"), "Ask or log");
  assert.equal(restLabel("yes"), "Your answer");
});

test("the box asks for a yes only about one change that removes nothing", () => {
  const ask = (approval) => ({ metadata: { approval } });
  const turn = (...interrupts) => ({ status: "waiting", interrupts });
  assert.equal(quickAnswer(turn(ask({ title: "Mark a plan action as done" }))), "Mark a plan action as done");
  assert.equal(quickAnswer(turn(ask({ title: "Delete an entry", destructive: true }))), null);
  assert.equal(quickAnswer(turn(ask({ title: "A" }), ask({ title: "B" }))), null);
  assert.equal(quickAnswer({ status: "done" }), null);
  assert.equal(quickAnswer(null), null);
});

test("saved is said for an entry that can still be undone", () => {
  assert.equal(savedEntry({ status: "done", parts: [{ undo: { done: false } }] }), true);
  assert.equal(savedEntry({ status: "done", parts: [{ undo: { done: true } }] }), false);
  assert.equal(savedEntry({ status: "running", parts: [{ undo: {} }] }), false);
});
