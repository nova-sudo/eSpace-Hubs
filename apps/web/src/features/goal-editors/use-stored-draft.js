"use client";

/**
 * A typed draft that survives leaving the page (see draft-store.js) and is
 * re-seeded when the saved value under it changes.
 *
 * `initial` is what the server has. An untouched draft follows it — without
 * that, an editor mounted before its note loaded held "" as an edit and
 * saved it over the real note. A draft the person changed is never replaced.
 * `keyOf` turns an object value into something comparable.
 *
 *   const { draft, setDraft, dirty, discard, settle } = useStoredDraft({ goalId, slot, initial });
 *   settle(value)  // `value` reached the server: stop keeping it
 *   discard()      // the person chose to throw the draft away
 */

import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { useSession } from "@/features/auth";
import { draftStore } from "./draft-store.js";

const same = (v) => v;

/** The slot of one cadence window. */
export function windowSlot(weekStart) {
  return `w:${weekStart.getTime()}`;
}

export function useStoredDraft({ goalId, slot = "now", initial, keyOf = same }) {
  const { user } = useSession();
  const userId = user?.id ?? null;
  const place = `${userId}|${goalId}|${slot}`;
  const load = () => draftStore.read(userId, goalId, slot) ?? initial;

  const [draft, setState] = useState(load);
  const [seed, setSeed] = useState(initial);
  const [at, setAt] = useState(place);
  // Adjusting state during render: React's documented way to reset on a
  // changed prop, without a commit that shows the stale draft.
  if (at !== place) {
    setAt(place);
    setSeed(initial);
    setState(load());
  } else if (keyOf(initial) !== keyOf(seed)) {
    setSeed(initial);
    if (keyOf(draft) === keyOf(seed)) setState(initial);
  }

  const latest = useRef({ draft, initial, mounted: false });
  useLayoutEffect(() => {
    latest.current = { draft, initial, mounted: true };
  });
  useLayoutEffect(() => () => (latest.current.mounted = false), []);

  const setDraft = useCallback(
    (next) => {
      const value = typeof next === "function" ? next(latest.current.draft) : next;
      latest.current.draft = value;
      setState(value);
      if (keyOf(value) === keyOf(latest.current.initial)) draftStore.clear(userId, goalId, slot);
      else draftStore.write(userId, goalId, slot, value);
    },
    [userId, goalId, slot, keyOf],
  );

  const discard = useCallback(() => setDraft(latest.current.initial), [setDraft]);

  // Runs after a save, possibly once the editor is gone. Text typed since the
  // save was pressed is a new draft and stays.
  const settle = useCallback(
    (value, next) => {
      const stored = draftStore.read(userId, goalId, slot);
      if (stored !== undefined && keyOf(stored) === keyOf(value)) draftStore.clear(userId, goalId, slot);
      if (next !== undefined && latest.current.mounted && keyOf(latest.current.draft) === keyOf(value)) {
        latest.current.draft = next;
        setState(next);
      }
    },
    [userId, goalId, slot, keyOf],
  );

  return { draft, setDraft, dirty: keyOf(draft) !== keyOf(initial), discard, settle };
}
