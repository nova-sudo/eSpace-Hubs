import test from "node:test";
import assert from "node:assert/strict";
import { watchAppend } from "./watch-entry.js";

function fakeStore(rows = []) {
  let list = rows;
  let error = null;
  const subs = new Set();
  let id = 0;
  const emit = () => [...subs].forEach((cb) => cb());
  return {
    io: {
      read: () => list,
      subscribe: (cb) => (subs.add(cb), () => subs.delete(cb)),
      failed: () => Boolean(error),
    },
    subs,
    append: (value, ts = 1) => {
      const entry = { goalId: "g", ts, value };
      list = [...list, entry];
      error = null;
      emit();
      return { ok: true, entry };
    },
    accept(entry) {
      list = list.map((e) => (e === entry ? { ...e, id: `s${rows.length}-${++id}-${Math.random()}` } : e));
      emit();
    },
    reject(entry) {
      list = list.filter((e) => e !== entry);
      error = { message: "down" };
      emit();
    },
    remove(entry) {
      list = list.filter((e) => e !== entry);
      error = null;
      emit();
    },
  };
}

test("resolves only once the server's row is in", async () => {
  const s = fakeStore([{ id: "old", goalId: "g", ts: 1, value: 9 }]);
  const w = watchAppend(s.io, "g", () => s.append(1));
  let settled = false;
  void w.done.then(() => (settled = true));
  await Promise.resolve();
  assert.equal(settled, false);
  s.accept(w.entry);
  const r = await w.done;
  assert.equal(r.ok, true);
  assert.notEqual(r.entry.id, "old");
  assert.equal(s.subs.size, 0);
});

test("a rolled-back entry is a failure, even next to one that saved at the same moment", async () => {
  const s = fakeStore();
  const a = watchAppend(s.io, "g", () => s.append(1));
  const b = watchAppend(s.io, "g", () => s.append(1));
  s.accept(b.entry);
  s.reject(a.entry);
  assert.equal((await b.done).ok, true);
  assert.deepEqual(await a.done, { ok: false, error: true });
});

test("a retry that works after the failure is reported once", async () => {
  const s = fakeStore();
  const late = [];
  const w = watchAppend(s.io, "g", () => s.append("note"), { onLate: (e) => late.push(e) });
  s.reject(w.entry);
  assert.equal((await w.done).ok, false);
  const other = s.append("something else");
  s.accept(other.entry);
  assert.equal(late.length, 0);
  const retry = s.append("note");
  s.accept(retry.entry);
  assert.equal(late.length, 1);
  assert.equal(s.subs.size, 0);
});

test("an entry taken out before the answer is neither saved nor failed", async () => {
  const s = fakeStore();
  const w = watchAppend(s.io, "g", () => s.append(1));
  s.remove(w.entry);
  assert.deepEqual(await w.done, { ok: false });
});

test("a refused value reports its errors", async () => {
  const w = watchAppend(fakeStore().io, "g", () => ({ ok: false, errors: ["value: required"] }));
  assert.deepEqual(await w.done, { ok: false, errors: ["value: required"] });
});
