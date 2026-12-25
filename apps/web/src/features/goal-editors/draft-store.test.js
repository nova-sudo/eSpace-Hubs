import test from "node:test";
import assert from "node:assert/strict";
import { DRAFTS_STORAGE_KEY, createDraftStore } from "./draft-store.js";

function memory() {
  const map = new Map();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, v),
    removeItem: (k) => map.delete(k),
    has: (k) => map.has(k),
  };
}

test("a draft comes back for the same person, goal and window only", () => {
  const s = createDraftStore(() => mem);
  const mem = memory();
  s.write("u1", "g1", "w:1", "half a note");
  assert.equal(s.read("u1", "g1", "w:1"), "half a note");
  assert.equal(s.read("u1", "g1", "w:2"), undefined);
  assert.equal(s.read("u1", "g2", "w:1"), undefined);
  assert.equal(s.read("u2", "g1", "w:1"), undefined);
});

test("another person's first draft replaces the earlier person's", () => {
  const mem = memory();
  const s = createDraftStore(() => mem);
  s.write("u1", "g1", "now", "private");
  s.write("u2", "g1", "now", "mine");
  assert.equal(s.read("u1", "g1", "now"), undefined);
  assert.equal(mem.getItem(DRAFTS_STORAGE_KEY).includes("private"), false);
});

test("clearing the last draft removes the key", () => {
  const mem = memory();
  const s = createDraftStore(() => mem);
  s.write("u1", "g1", "now", "a");
  s.write("u1", "g2", "now", "b");
  s.clear("u1", "g1", "now");
  assert.equal(s.read("u1", "g2", "now"), "b");
  s.clear("u1", "g2", "now");
  assert.equal(mem.has(DRAFTS_STORAGE_KEY), false);
});

test("old drafts are dropped on the next write", () => {
  let t = 0;
  const mem = memory();
  const s = createDraftStore(() => mem, () => t);
  s.write("u1", "g1", "now", "old");
  t = 100 * 24 * 60 * 60 * 1000;
  s.write("u1", "g2", "now", "new");
  assert.equal(s.read("u1", "g1", "now"), undefined);
  assert.equal(s.read("u1", "g2", "now"), "new");
});

test("storage that throws, or holds rubbish, never breaks typing", () => {
  const broken = createDraftStore(() => {
    throw new Error("denied");
  });
  broken.write("u1", "g1", "now", "x");
  assert.equal(broken.read("u1", "g1", "now"), undefined);
  broken.clearAll();
  const mem = memory();
  mem.setItem(DRAFTS_STORAGE_KEY, "{not json");
  assert.equal(createDraftStore(() => mem).read("u1", "g1", "now"), undefined);
});
