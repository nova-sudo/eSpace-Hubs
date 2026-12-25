/**
 * The framework-free half of draft flushing (see draft-flush-context.jsx).
 *
 * An entry is `{ dirty, flush, focus?, discard? }`. `discard()` throws the
 * draft away for good: drafts outlive the page now, so a host that asked
 * "Discard it?" has to say so or the text comes back. `flush()` reports whether the
 * draft actually saved: `false` or `{ ok: false }` means it did NOT (a
 * validation error, a rejected append) — the draft is still there and the
 * host must not close over it. Anything else counts as saved, so an editor
 * that returns nothing keeps working.
 */

/** True when a flush result says the draft did not save. */
export function flushFailed(result) {
  return result === false || (result != null && typeof result === "object" && result.ok === false);
}

export function createDraftRegistry() {
  const map = new Map();
  return {
    map,
    register(id, entry) {
      map.set(id, entry);
    },
    unregister(id) {
      map.delete(id);
    },
    anyDirty() {
      for (const d of map.values()) if (d.dirty) return true;
      return false;
    },
    discardAll() {
      for (const d of map.values()) if (d.dirty) d.discard?.();
    },
    /**
     * Flush every dirty draft (in registration order). Every dirty draft is
     * attempted even after one fails, so a valid note still saves next to an
     * invalid pair. `{ ok: false, failed }` lists the entries that did not
     * save, first one first — the host focuses `failed[0]`. `saved` resolves
     * to whether the server took all of them (a flush says so by returning
     * `saved`, a promise of `{ ok }`), so a host doesn't close, or say
     * "logged", over an entry that was then refused.
     */
    flushAll() {
      const failed = [];
      const saves = [];
      for (const d of map.values()) {
        if (!d.dirty) continue;
        let res;
        try {
          res = d.flush?.();
        } catch {
          res = false;
        }
        if (flushFailed(res)) failed.push(d);
        else if (res?.saved) saves.push(res.saved);
      }
      const saved = Promise.all(saves).then((all) => all.every((r) => r?.ok !== false));
      return { ok: failed.length === 0, failed, saved };
    },
  };
}
