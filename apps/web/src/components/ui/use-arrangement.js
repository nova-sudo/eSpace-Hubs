"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import {
  EMPTY,
  carrySuggestion,
  getAnswerPlace,
  getArrangement,
  getCanRearrange,
  getDrawsNotes,
  getKeepBlocked,
  getNotesAway,
  revealPage,
  setCanRearrange,
  setDrawsNotes,
  setKeepBlocked,
  subscribeArrangement,
  subscribeCanRearrange,
  subscribeDrawsNotes,
  subscribeKeepBlocked,
} from "@/lib/arrangement";

/** What the agent has put on the page (lib/arrangement.js). */
export const useArrangement = () => useSyncExternalStore(subscribeArrangement, getArrangement, () => EMPTY);

/** Does the page on screen rearrange itself? */
export const useCanRearrange = () => useSyncExternalStore(subscribeCanRearrange, getCanRearrange, () => false);

/** While mounted and `on`, this page gives the agent's pieces their place. */
export function useOffersArrangement(on = true) {
  useEffect(() => {
    setCanRearrange(on);
    return () => setCanRearrange(false);
  }, [on]);
}

/** Does the page on screen draw the questions and replies as notes? */
export const useDrawsNotes = () => useSyncExternalStore(subscribeDrawsNotes, getDrawsNotes, () => false);

/** Has the person put the notes away? */
export const useNotesAway = () => useSyncExternalStore(subscribeDrawsNotes, getNotesAway, () => true);

/** Where the shell draws the notes and pieces on a page that doesn't itself: an element, or null. */
export const useAnswerPlace = () => useSyncExternalStore(subscribeDrawsNotes, getAnswerPlace, () => null);

/** While mounted and `on`, this page draws them, and the dock leaves them out. */
export function useOffersNotes(on = true) {
  useEffect(() => {
    setDrawsNotes(on);
    return () => setDrawsNotes(false);
  }, [on]);
}

/** Why Keep is off on this page, or null. */
export const useKeepBlocked = () => useSyncExternalStore(subscribeKeepBlocked, getKeepBlocked, () => null);

/** While mounted with a `line`, a suggested move can't be saved, and the dock says the line. */
export function useBlocksKeep(line) {
  useEffect(() => {
    setKeepBlocked(line);
    return () => setKeepBlocked(null);
  }, [line]);
}

/**
 * `onClick` for a piece's link to its own page. Already there, it uncovers the
 * page. `carry` takes a waiting move along.
 */
export function usePieceLink(href, { carry = false } = {}) {
  const pathname = usePathname();
  return useCallback(
    (e) => {
      // A new tab leaves this page, and what is on it, as they are.
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      if (href === pathname) {
        e.preventDefault();
        revealPage({ keepMove: true });
      } else if (carry) carrySuggestion(href);
    },
    [href, pathname, carry],
  );
}
