"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ConfirmDialog } from "@/components/ui";
import { setLeaveGuard } from "@/lib/leave-guard";

/**
 * Asks before the user leaves with unsaved work: links, the back button,
 * closing the tab, and anything that goes through `leaveThen`. Render the
 * returned `dialog`; `ask(go)` asks the same question from the page itself.
 */
export function useLeaveGuard(active) {
  const router = useRouter();
  const [pending, setPending] = useState(null);
  const passing = useRef(false);
  const ask = (go) => (active ? setPending(() => go) : go());

  useEffect(() => {
    if (!active) return undefined;
    passing.current = false;
    // A menu that was clicked has to close and hand focus back first, or it
    // keeps both focus and clicks away from the question.
    const hold = (go) => setTimeout(() => setPending(() => go), 50);
    const remove = setLeaveGuard(hold);

    const onUnload = (e) => {
      if (!passing.current) e.preventDefault();
    };
    const onClick = (e) => {
      const a = e.target.closest?.("a[href]");
      if (!a || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      if ((a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      const to = new URL(a.href, window.location.href);
      // Another site is caught by `beforeunload`; an in-page jump isn't leaving.
      if (to.origin !== window.location.origin || (to.pathname === window.location.pathname && to.hash)) return;
      e.preventDefault(); // next/link doesn't navigate a prevented click
      hold(() => router.push(to.pathname + to.search + to.hash));
    };
    // Back and forward. The router acts on `popstate` before any listener
    // here could, so stop the move itself. A browser without the
    // Navigation API leaves without asking.
    const onTraverse = (e) => {
      if (passing.current || e.navigationType !== "traverse" || !e.cancelable) return;
      e.preventDefault();
      const steps = e.destination.index - window.navigation.currentEntry.index;
      hold(() => window.history.go(steps));
    };

    window.addEventListener("beforeunload", onUnload);
    window.navigation?.addEventListener("navigate", onTraverse);
    document.addEventListener("click", onClick, true);
    return () => {
      remove();
      window.removeEventListener("beforeunload", onUnload);
      window.navigation?.removeEventListener("navigate", onTraverse);
      document.removeEventListener("click", onClick, true);
    };
  }, [active, router]);

  const dialog = (
    <ConfirmDialog
      open={pending !== null}
      title="Leave without saving?"
      body="Your changes to the plan will be lost."
      confirmLabel="Leave"
      cancelLabel="Keep editing"
      onClose={() => setPending(null)}
      onConfirm={() => {
        passing.current = true;
        setPending(null);
        pending();
      }}
    />
  );
  return { ask, dialog };
}
