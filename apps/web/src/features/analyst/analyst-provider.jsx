"use client";

/**
 * App-level state for the Analyst page. Replaces the old ChatProvider.
 *
 * Exposes:
 *   - open / close        (the swipe-in overlay)
 *   - mode / setMode      ("analysis" | "review" | "widgets" | "chat")
 *   - requestOpen(mode)   (loads the overlay the first time, then opens it)
 *   - Page                (the overlay's component once it was asked for)
 *
 * Kept as a React context because the activator in the header and the page
 * itself live as siblings under AppShell. Context avoids prop-drilling + a
 * store; the shape is tiny so re-renders are cheap.
 */

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useSession } from "@/features/auth";
import { restoreProposals } from "./classify-run-store";

const AnalystContext = createContext(null);

export const ANALYST_MODES = Object.freeze({
  ANALYSIS: "analysis",
  REVIEW: "review",
  WIDGETS: "widgets",
  CHAT: "chat",
});

const OPENING_TOAST = "analyst-opening";

/** The overlay is most of a page, so its code comes with the first opening. */
let loading = null;
const loadPage = () =>
  (loading ??= import("./analyst-page").then(
    (m) => m.AnalystPage,
    (err) => {
      loading = null;
      throw err;
    },
  ));

export function AnalystProvider({ children }) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState(ANALYST_MODES.WIDGETS);
  // The overlay itself, from its first opening on this page until the page goes.
  const [Page, setPage] = useState(null);
  const userId = useSession().user?.id ?? null;
  useEffect(() => restoreProposals(userId), [userId]);

  // Hide horizontal overflow so the slide-in doesn't expose a 200% scroll
  // area. Same trick as the old chat provider — scoped to html so sticky
  // headers keep working.
  useEffect(() => {
    if (typeof document === "undefined") return;
    const prev = document.documentElement.style.overflowX;
    document.documentElement.style.overflowX = "hidden";
    return () => {
      document.documentElement.style.overflowX = prev;
    };
  }, []);

  // Escape, focus trap and focus restore live with the dialog itself
  // (analyst-page.jsx) — it knows whether a nested dialog owns the key.

  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);

  const close = useCallback(() => setOpen(false), []);
  const requestOpen = useCallback(async (nextMode) => {
    if (nextMode) setMode(nextMode);
    // Only a slow connection sees this.
    const slow = setTimeout(() => toast.loading("Opening the analyst…", { id: OPENING_TOAST }), 500);
    try {
      const Overlay = await loadPage();
      if (gone.current) return;
      setPage(() => Overlay);
      // Drawn closed first: it slides in, and its focus trap still sees what opened it.
      requestAnimationFrame(() => requestAnimationFrame(() => setOpen(true)));
    } catch {
      if (!gone.current) toast.error("The analyst didn't load. Check your connection and try again.");
    } finally {
      clearTimeout(slow);
      toast.dismiss(OPENING_TOAST);
    }
  }, []);

  const value = useMemo(
    () => ({
      open,
      close,
      mode,
      setMode,
      requestOpen,
      Page,
    }),
    [open, mode, close, requestOpen, Page],
  );

  return <AnalystContext.Provider value={value}>{children}</AnalystContext.Provider>;
}

export function useAnalyst() {
  const ctx = useContext(AnalystContext);
  if (!ctx) {
    throw new Error("useAnalyst must be used inside <AnalystProvider>");
  }
  return ctx;
}

/**
 * Non-throwing variant — returns null when there's no <AnalystProvider>
 * above. Used by GoalWidget, which renders both inside the analyst
 * overlay AND on standalone pages/tests: a mounted widget's "re-analyze"
 * wants to open the overlay's Review pane when the provider is present,
 * and fall back to its direct save path when it isn't.
 */
export function useAnalystOptional() {
  return useContext(AnalystContext);
}
