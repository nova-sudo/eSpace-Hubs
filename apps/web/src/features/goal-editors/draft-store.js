/**
 * Half-typed entries, kept in this browser so leaving the page doesn't lose
 * them. One localStorage blob, `{ userId, drafts: { "<goal>|<slot>": { value, at } } }`:
 *
 *   - Per goal and slot. A slot is a cadence window ("w:<start ms>"), or
 *     "now" for a widget body, which always writes into the current window —
 *     a draft started on Saturday must still be there on Sunday.
 *   - Tagged with the account it was typed in. Another account's blob is
 *     never read, and the first write replaces it.
 *   - Wiped with the rest of the user's storage on every auth transition.
 *
 * Never sent anywhere. Storage that throws (private mode, quota) turns every
 * call into a no-op: the draft then lives only as long as the page.
 */

export const DRAFTS_STORAGE_KEY = "espace-devhub:goal-drafts";

const MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;

export function createDraftStore(getStorage, now = Date.now) {
  const load = (userId) => {
    try {
      const raw = JSON.parse(getStorage()?.getItem(DRAFTS_STORAGE_KEY) || "null");
      if (!userId || raw?.userId !== userId || !raw.drafts || typeof raw.drafts !== "object") return {};
      return raw.drafts;
    } catch {
      return {};
    }
  };
  const save = (userId, drafts) => {
    try {
      const storage = getStorage();
      const live = Object.entries(drafts).filter(([, d]) => now() - d.at < MAX_AGE_MS);
      if (live.length === 0) storage?.removeItem(DRAFTS_STORAGE_KEY);
      else storage?.setItem(DRAFTS_STORAGE_KEY, JSON.stringify({ userId, drafts: Object.fromEntries(live) }));
    } catch {
      /* no storage: the draft lives only as long as the page */
    }
  };
  const keyOf = (goalId, slot) => `${goalId}|${slot}`;

  return {
    /** The stored value, or undefined. */
    read(userId, goalId, slot) {
      return load(userId)[keyOf(goalId, slot)]?.value;
    },
    write(userId, goalId, slot, value) {
      if (!userId || !goalId) return;
      save(userId, { ...load(userId), [keyOf(goalId, slot)]: { value, at: now() } });
    },
    clear(userId, goalId, slot) {
      if (!userId) return;
      const drafts = { ...load(userId) };
      if (!(keyOf(goalId, slot) in drafts)) return;
      delete drafts[keyOf(goalId, slot)];
      save(userId, drafts);
    },
    clearAll() {
      try {
        getStorage()?.removeItem(DRAFTS_STORAGE_KEY);
      } catch {
        /* nothing stored */
      }
    },
  };
}

export const draftStore = createDraftStore(() => (typeof window === "undefined" ? null : window.localStorage));

if (typeof window !== "undefined") {
  window.addEventListener("auth:user-storage-cleared", () => draftStore.clearAll());
}
