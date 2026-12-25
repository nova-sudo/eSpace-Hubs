import test from "node:test";
import assert from "node:assert/strict";

// The store as a browser tab has it after a reload with a question waiting.
const waiting = {
  threadId: "th", messages: [{ id: "u1", role: "user", content: "Rename it" }], notes: {},
  turns: [{ id: "u1", text: "Rename it", status: "waiting", parts: [], interrupts: [{ id: "i1" }] }],
};
const saved = new Map([["espace-devhub:agent", JSON.stringify(waiting)]]);
globalThis.sessionStorage = { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v), removeItem: (k) => saved.delete(k) };
globalThis.window = Object.assign(new EventTarget(), { location: { pathname: "/dev", search: "" } });
globalThis.fetch = async () => { throw new Error("offline"); };

test("what became of an approved change stays in the dock after the run ends", async () => {
  const { answerApproval, isRunning, retry } = await import("./agent-store.js");
  const { shownExchange } = await import("./conversation.js");
  const { shownExchangeId, showExchange } = await import("./presence-flags.js");
  const settled = async () => { while (isRunning()) await new Promise((r) => setTimeout(r, 5)); };
  const turns = () => JSON.parse(saved.get("espace-devhub:agent")).turns;

  answerApproval(true, { hub: "dev" });
  await settled();
  assert.equal(turns().at(-1).status, "error");
  assert.equal(shownExchange(turns(), shownExchangeId())?.id, "u1");

  showExchange(null);
  retry({ hub: "dev" });
  await settled();
  assert.equal(shownExchange(turns(), shownExchangeId())?.id, "u1");
});

test("cleared notes come back with the one that was picked, until something else is asked", async () => {
  const { canUndoClear, clearNotes, isRunning, resetConversation, send, stop, undoClear } = await import("./agent-store.js");
  const { shownExchangeId } = await import("./presence-flags.js");
  const settled = async () => { while (isRunning()) await new Promise((r) => setTimeout(r, 5)); };
  const kept = () => JSON.parse(saved.get("espace-devhub:agent") ?? "null");

  resetConversation();
  send("One", { hub: "dev" });
  await settled();
  const before = kept();
  const picked = shownExchangeId();

  clearNotes();
  assert.equal(kept(), null);
  assert.equal(shownExchangeId(), null);
  assert.equal(canUndoClear(), true);
  undoClear();
  assert.deepEqual(kept(), before);
  assert.equal(shownExchangeId(), picked);
  assert.equal(canUndoClear(), false);

  clearNotes();
  send("Two", { hub: "dev" });
  assert.equal(canUndoClear(), false);
  undoClear();
  await settled();
  assert.deepEqual(kept().turns.map((t) => t.text), ["Two"]);

  // An answer that was still coming comes back as stopped.
  send("Three", { hub: "dev" });
  clearNotes();
  undoClear();
  assert.equal(kept().turns.at(-1).status, "stopped");
  stop();
});

test("signing out leaves no cleared notes to bring back", async () => {
  const { canUndoClear, clearNotes, isRunning, send } = await import("./agent-store.js");
  send("Private", { hub: "dev" });
  while (isRunning()) await new Promise((r) => setTimeout(r, 5));
  clearNotes();
  assert.equal(canUndoClear(), true);
  window.dispatchEvent(new Event("auth:user-storage-cleared"));
  assert.equal(canUndoClear(), false);
});
