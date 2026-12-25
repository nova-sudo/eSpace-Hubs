"use client";

/**
 * Log an entry and say what became of it: "Saving…", then "Saved · …" once
 * the server has it, or that it wasn't saved. The inputs store shows the
 * entry at once and takes it back on failure (with a Retry toast), so a note
 * written before the answer used to stand next to that toast and say "Saved".
 *
 *   const { save, note } = useSaveEntry(goalId);
 *   save(value, { ts, note: text, saved: () => "Saved · W40 now 3", onSaved });
 *   <SavedNote note={note} />
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  INPUTS_CHANGE_EVENT,
  appendEntry,
  getInputsState,
  readGoalEntries,
} from "@/features/goal-inputs";
import { watchAppend } from "./watch-entry.js";

const HOLD_MS = 4000;

const io = {
  read: readGoalEntries,
  failed: () => Boolean(getInputsState().error),
  subscribe(cb) {
    window.addEventListener(INPUTS_CHANGE_EVENT, cb);
    return () => window.removeEventListener(INPUTS_CHANGE_EVENT, cb);
  },
};

/** The rows the server has. One without an id is still on its way there. */
export function savedEntries(entries) {
  return (entries || []).filter((e) => e.id);
}

export function useSaveEntry(goalId) {
  const [note, setNote] = useState(null); // null | { kind: "saving"|"saved"|"failed", text }
  const turn = useRef(0);
  const timer = useRef(null);

  const say = useCallback((next) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setNote(next);
    if (next?.kind === "saved") timer.current = setTimeout(() => setNote(null), HOLD_MS);
  }, []);
  useEffect(() => () => timer.current && clearTimeout(timer.current), []);

  const save = useCallback(
    async (value, { ts, note: text, saved, failed = "Not saved.", onSaved } = {}) => {
      const mine = ++turn.current;
      const { done } = watchAppend(
        io,
        goalId,
        () => appendEntry({ goalId, value, note: text, ...(ts != null ? { ts } : {}) }),
        {
          onLate: () => {
            onSaved?.();
            if (mine === turn.current) say({ kind: "saved", text: words(saved) });
          },
        },
      );
      say({ kind: "saving", text: "Saving…" });
      const res = await done;
      if (res.ok) onSaved?.(res.entry);
      // Of several quick taps only the last one speaks, but a failure always does.
      if (res.error || res.errors) {
        say({ kind: "failed", text: res.errors ? `${failed} ${res.errors.join(", ")}` : failed });
      } else if (mine === turn.current) {
        say(res.ok ? { kind: "saved", text: words(saved) } : null);
      }
      return res;
    },
    [goalId, say],
  );

  return { save, note, say, saving: note?.kind === "saving" };
}

function words(saved) {
  return (typeof saved === "function" ? saved() : saved) || "Saved";
}
