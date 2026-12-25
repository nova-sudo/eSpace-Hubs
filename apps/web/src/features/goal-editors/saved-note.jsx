"use client";

import { cn } from "@/lib/cn";

/** What became of the last entry (see use-save-entry.js). One polite live region. */
export function SavedNote({ note, className }) {
  return (
    <span
      role="status"
      aria-live="polite"
      className={cn(
        "min-h-[18px] text-[12px] font-semibold",
        note?.kind === "failed" ? "text-peach-text" : "text-muted-fg",
        className,
      )}
    >
      {note?.text}
    </span>
  );
}
