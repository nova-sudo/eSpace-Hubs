"use client";

/**
 * Taking an entry back: a button that is always there and says what it
 * removes, an Undo, and focus that lands on the next row instead of falling
 * to the top of the page.
 *
 *   const { listRef, fallbackRef, removeEntry, removed } = useRemoval(goalId);
 *   <ul ref={listRef}> … <RemoveButton what="the note of Dec 3" onClick={() => removeEntry(e, "Note", i)} />
 */

import { useCallback, useRef } from "react";
import { X } from "lucide-react";
import { toast } from "sonner";
import { isAssignedGoalId } from "@espace-devhub/shared/goal-specs";
import { IconButton } from "@/components/ui";
import {
  INPUTS_CHANGE_EVENT,
  appendEntry,
  readGoalEntries,
  removeEntry as removeFromStore,
} from "@/features/goal-inputs";

/** A shared goal's entries can be added to, never taken out (the server refuses). */
export function canRemoveEntries(goalId) {
  return Boolean(goalId) && !isAssignedGoalId(goalId);
}

export function RemoveButton({ what, ...rest }) {
  return (
    <IconButton label={`Remove ${what}`} size="sm" onCard data-remove="" {...rest}>
      <X size={14} aria-hidden="true" />
    </IconButton>
  );
}

export function useRemoval(goalId) {
  const listRef = useRef(null);
  const fallbackRef = useRef(null);

  /** Focus the row that took this one's place, else the one before, else the form. */
  const focusFrom = useCallback((index) => {
    requestAnimationFrame(() => {
      // No list (a counter's "−"): focus only moves if the button went away.
      const now = document.activeElement;
      if (!listRef.current && now && now !== document.body && !now.disabled) return;
      const buttons = listRef.current?.querySelectorAll("[data-remove]") ?? [];
      (buttons[index] || buttons[index - 1] || fallbackRef.current)?.focus?.({ preventScroll: true });
    });
  }, []);

  /**
   * Say something is gone, with a way back. `undo` puts it back. `saving` is
   * the save that removed it: if that fails, nothing is gone after all.
   */
  const removed = useCallback(
    (what, index, undo, saving) => {
      focusFrom(index);
      const id = toast(`${what} removed`, {
        action: {
          label: "Undo",
          onClick: () => {
            undo();
            focusFrom(index);
          },
        },
      });
      saving?.then((res) => {
        if (res.error) toast.dismiss(id);
      });
      return id;
    },
    [focusFrom],
  );

  /** Remove one saved entry. Undo logs it again with its value, note and time. */
  const removeEntry = useCallback(
    (entry, what, index) => {
      removeFromStore(goalId, entry);
      let stop = () => {};
      const id = removed(what, index, () => {
        stop();
        appendEntry({ goalId, value: entry.value, note: entry.note, ts: entry.ts });
      });
      stop = whenReturned(goalId, entry, () =>
        toast.error(`Couldn't remove it, so it's back in the list`, { id, action: undefined }),
      );
    },
    [goalId, removed],
  );

  return { listRef, fallbackRef, removeEntry, removed };
}

const GIVE_UP_MS = 60_000;

/** The store puts a row back when the server refused to delete it, and says nothing. */
function whenReturned(goalId, entry, cb) {
  const check = () => {
    if (!readGoalEntries(goalId).includes(entry)) return;
    stop();
    cb();
  };
  const stop = () => {
    window.removeEventListener(INPUTS_CHANGE_EVENT, check);
    clearTimeout(timer);
  };
  const timer = setTimeout(stop, GIVE_UP_MS);
  window.addEventListener(INPUTS_CHANGE_EVENT, check);
  return stop;
}
