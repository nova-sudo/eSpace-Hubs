"use client";

import { useEffect, useSyncExternalStore } from "react";
import { getPageStatus, setPageStatus, subscribePageStatus } from "@/lib/agent-presence";

/** A page reports "loading" or "error" (or "rest") to the agent's logo while it is mounted. */
export function usePageStatus(status = "rest") {
  useEffect(() => {
    setPageStatus(status);
    return () => setPageStatus("rest");
  }, [status]);
}

/** The shell's logo reads what the page reported. */
export function useReportedPageStatus() {
  return useSyncExternalStore(subscribePageStatus, getPageStatus, () => "rest");
}
