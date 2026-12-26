"use client";

/**
 * The sticky notes on every page that isn't Home. They stand still beside the
 * page while it scrolls, and the page (PageContainer) gives way by the same
 * room on both sides, so its content stays in the middle of the window. It
 * reads that from `--notes-left`, `--notes-right` and `--notes-top` (and
 * `--notes-gap`, for what reaches past its edge). Put away, they are a tab and
 * the page has its full width.
 */

import { useCallback, useEffect, useState } from "react";
import { AgentNotes, NotesTab } from "@/features/agent";

/** The narrowest a page may get beside notes. */
const PAGE_MIN = 720;
const SIDES_FROM = 1264;

/**
 * The window under the header. `down` is how far a banner above the header
 * pushes it, until the page is scrolled.
 */
function useWindowStage() {
  const [stage, setStage] = useState(null);
  useEffect(() => {
    const root = document.documentElement;
    const look = () => {
      const header = parseFloat(getComputedStyle(root).getPropertyValue("--header-height")) || 0;
      const bar = document.querySelector("header")?.getBoundingClientRect().bottom ?? header;
      const down = Math.max(0, Math.round(bar - header));
      // A scrollbar doesn't make a 1200px window a narrow one.
      const width = window.innerWidth >= SIDES_FROM ? Math.max(SIDES_FROM, root.clientWidth) : root.clientWidth;
      const next = { width, height: window.innerHeight - header - down, down };
      root.style.setProperty("--notes-down", `${down}px`);
      setStage((old) => (old && old.width === next.width && old.height === next.height && old.down === down ? old : next));
    };
    look();
    const ro = new ResizeObserver(look);
    ro.observe(document.body);
    window.addEventListener("resize", look);
    window.addEventListener("scroll", look, { passive: true });
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", look);
      window.removeEventListener("scroll", look);
      root.style.removeProperty("--notes-down");
    };
  }, []);
  return stage;
}

function takeRoom({ left, right, top }) {
  const { style } = document.documentElement;
  const side = Math.max(left, right);
  for (const [name, size] of Object.entries({ left: side, right: side, top })) {
    if (size) style.setProperty(`--notes-${name}`, `${size}px`);
    else style.removeProperty(`--notes-${name}`);
  }
  // How far something may reach past the page's edge before it is under a note.
  if (side) style.setProperty("--notes-gap", "16px");
  else style.removeProperty("--notes-gap");
}

function Out({ onPutAway }) {
  const stage = useWindowStage();
  const onRoom = useCallback(takeRoom, []);
  if (!stage) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 top-[calc(var(--header-height)+var(--notes-down,0px))] z-[4]">
      <AgentNotes stage={stage} min={PAGE_MIN} onRoom={onRoom} onPutAway={onPutAway} />
    </div>
  );
}

const focusOn = (selector) => requestAnimationFrame(() => document.querySelector(selector)?.focus({ preventScroll: true }));

export function PageNotes({ away, onAway }) {
  const open = () => {
    onAway(false);
    // The notes are measured before they are drawn.
    requestAnimationFrame(() => focusOn("[data-note-pick]"));
  };
  const putAway = () => {
    onAway(true);
    focusOn("[data-notes-tab]");
  };
  return away ? <NotesTab onOpen={open} /> : <Out onPutAway={putAway} />;
}
