"use client";

/** What a message is about: ask, log work or get ready. `floating` where they stand on the page itself. */

import { CircleDot, Package, PencilLine } from "lucide-react";
import { cn } from "@/lib/cn";

export const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 focus-visible:ring-offset-card";
const ICONS = { ask: CircleDot, log: PencilLine, ready: Package };
const TINTS = { sky: "bg-sky text-sky-ink", mint: "bg-mint text-mint-ink", lav: "bg-lav text-lav-ink" };

export function ModeChips({ modes, mode, onPick, floating = false }) {
  return (
    <div role="group" aria-label="What is it about" className={cn("flex min-w-0 gap-1.5", !floating && "flex-1")}>
      {modes.map((m) => {
        const Icon = ICONS[m.id];
        const on = m.id === mode.id;
        return (
          <button
            key={m.id}
            type="button"
            aria-pressed={on}
            aria-label={m.label}
            title={m.label}
            onClick={() => onPick(m.id)}
            className={cn(
              "inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-[7px] whitespace-nowrap px-3 text-[13.5px] font-bold transition-[background,color,scale] active:scale-95",
              FOCUS,
              floating ? "rounded-full px-4 shadow-[var(--shadow-float),0_0_0_1px_var(--line)]" : "rounded-[var(--radius-lg)]",
              on ? TINTS[m.tone] : floating ? "bg-card text-fg hover:bg-card-alt" : "bg-card-alt text-fg hover:opacity-80",
            )}
          >
            <Icon size={16} aria-hidden="true" className="shrink-0" />
            <span className={on ? undefined : "hidden sm:inline"}>{m.label}</span>
          </button>
        );
      })}
    </div>
  );
}
