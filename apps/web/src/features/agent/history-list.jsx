"use client";

/** What was asked in this tab, newest first. Picking one shows its answer again. */

import { useEffect, useRef } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";

export function HistoryList({ turns, shownId, disabled, onPick, onStartOver, onClose }) {
  const root = useRef(null);
  useEffect(() => {
    root.current?.querySelector("button")?.focus({ preventScroll: true });
  }, []);
  // First in line for Esc: the list closes before the page or the dock does.
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      onClose();
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  return (
    <section ref={root} aria-label="Earlier questions" className="rounded-[var(--radius-lg)] bg-bg p-2">
      <ul className="max-h-[30vh] overflow-y-auto">
        {[...turns].reverse().map((t) => (
          <li key={t.id}>
            <button
              type="button"
              disabled={disabled}
              aria-current={t.id === shownId || undefined}
              onClick={() => onPick(t)}
              className={cn(
                "block min-h-11 w-full truncate rounded-[12px] px-3 text-left text-[13.5px] font-semibold hover:bg-card disabled:cursor-default disabled:opacity-50",
                t.id === shownId ? "text-muted-fg" : "text-fg",
              )}
            >
              {t.text}
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-1 flex justify-end">
        <Button variant="ghost" size="sm" onClick={onStartOver}>
          <Plus size={14} aria-hidden="true" />
          Start over
        </Button>
      </div>
    </section>
  );
}
