"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import {
  EMPTY,
  carrySuggestion,
  getArrangement,
  getCanRearrange,
  getKeepBlocked,
  revealPage,
  setCanRearrange,
  setKeepBlocked,
  subscribeArrangement,
  subscribeCanRearrange,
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
