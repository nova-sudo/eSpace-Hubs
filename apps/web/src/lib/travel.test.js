import assert from "node:assert/strict";
import test from "node:test";
import { travelCards } from "./travel.js";

test("a second change while the cards still slide starts from where they were seen", () => {
  globalThis.window = { matchMedia: () => ({ matches: false }) };
  // Stands at 300; a slide that has just begun shows it at 0.
  let sliding = true;
  const played = [];
  const card = {
    getAttribute: () => "a1",
    getAnimations: () => (sliding ? [{ id: "travel", cancel: () => { sliding = false; } }] : []),
    getBoundingClientRect: () => ({ left: 0, top: sliding ? 0 : 300, width: 100, height: 50 }),
    animate: (frames) => played.push(frames[0].transform),
  };
  travelCards({ querySelectorAll: () => [card] }, "data-card", new Map([["a1", card.getBoundingClientRect()]]));
  assert.deepEqual(played, ["translate(0px, -300px) scale(1, 1)"]);
  delete globalThis.window;
});
