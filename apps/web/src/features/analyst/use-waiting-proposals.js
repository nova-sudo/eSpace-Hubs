"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { useGoals } from "@/features/goals";
import { ANALYST_MODES, useAnalystOptional } from "./analyst-provider";
import { getPendingCount, pruneProposals, subscribeClassifyRun } from "./classify-run-store";

const none = () => 0;

/**
 * Tracker proposals that wait for a review: `{ count, open }`. `open()` shows
 * them in the analyst. They survive a reload in this browser.
 */
export function useWaitingProposals() {
  const count = useSyncExternalStore(subscribeClassifyRun, getPendingCount, none);
  const { allGoals, fetched } = useGoals();
  const requestOpen = useAnalystOptional()?.requestOpen;
  const open = useCallback(() => requestOpen?.(ANALYST_MODES.REVIEW), [requestOpen]);

  const known = fetched && count > 0 ? allGoals.l1s.flatMap((l1) => l1.l2s.map((l2) => l2.id)).join("\n") : null;
  useEffect(() => {
    if (known !== null) pruneProposals(new Set(known.split("\n")));
  }, [known]);

  return { count, open };
}
