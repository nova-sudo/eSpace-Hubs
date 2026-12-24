"use client";

import { useEffect, useSyncExternalStore } from "react";
import {
  EMPTY,
  getArrangement,
  getCanRearrange,
  setCanRearrange,
  subscribeArrangement,
  subscribeCanRearrange,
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
