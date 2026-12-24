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
