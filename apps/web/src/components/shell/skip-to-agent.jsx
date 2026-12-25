"use client";

/**
 * The first Tab stop of a page with the agent: straight to the message box,
 * which stands last in the page. Seen only while it has the focus.
 */

import { hasAgentHome, useActiveHub } from "@/features/hubs";
import { goToMessageBox } from "./message-box";

export function SkipToAgent() {
  const hub = useActiveHub();
  if (!hasAgentHome(hub?.id)) return null;
  return (
    <button
      type="button"
      onClick={goToMessageBox}
      className="no-print sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-[60] focus:rounded-full focus:bg-ink focus:px-5 focus:py-3 focus:text-[14px] focus:font-bold focus:text-ink-on"
    >
      Go to the message box
    </button>
  );
}
