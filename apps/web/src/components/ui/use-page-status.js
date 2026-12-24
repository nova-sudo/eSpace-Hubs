"use client";

import { useEffect, useSyncExternalStore } from "react";
import {
  getLogoRaised,
  getPageStatus,
  setLogoRaised,
  setPageStatus,
  subscribeLogoRaised,
  subscribePageStatus,
} from "@/lib/agent-presence";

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

/** While mounted, the centred logo stands higher (Home's starting and error states). */
export function useLogoRaised(on = true) {
  useEffect(() => {
    setLogoRaised(on);
    return () => setLogoRaised(false);
  }, [on]);
}

/** The shell's logo reads whether a page asked it to stand higher. */
export function useReportedLogoRaised() {
  return useSyncExternalStore(subscribeLogoRaised, getLogoRaised, () => false);
}
