"use client";

/**
 * Where the goal cards are stacked (below lg), a group that needs nothing is
 * one row until it's opened. On a wide screen the cards stand side by side and
 * the row isn't there.
 */

import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/cn";

export function GoalFold({ label, count, open, onToggle }) {
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={onToggle}
      className="col-span-full flex min-h-[52px] items-center justify-between gap-3 rounded-[var(--radius-xl)] bg-card px-[18px] py-2 text-left lg:hidden"
    >
      <span className="text-[14px] font-bold text-fg">
        {label} <span className="font-semibold tabular-nums text-muted-fg">({count})</span>
      </span>
      <ChevronDown size={18} aria-hidden="true" className={cn("shrink-0 text-muted-fg transition-transform motion-reduce:transition-none", open && "rotate-180")} />
    </button>
  );
}
