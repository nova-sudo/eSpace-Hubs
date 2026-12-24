"use client";

/**
 * The one row of controls over the map: how the cycle stands (opens the full
 * summary), the objective the map is narrowed to, and goals still to classify.
 */

import { useEffect, useRef, useState } from "react";
import { ChevronDown, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui";
import { loggedLine } from "@/features/goal-inputs";
import { cn } from "@/lib/cn";
import { GoalsSummary } from "./goals-overview";

export function MapToolbar({
  summary,
  ghostCount,
  onClassify,
  filter,
  onClearFilter,
  className,
}) {
  return (
    <div className={cn("flex flex-wrap items-center gap-2", className)}>
      <SummaryChip summary={summary} />
      {filter ? (
        <Button variant="ink" size="sm" onClick={onClearFilter} aria-label={`Clear the objective filter (${filter.title})`}>
          <span className="max-w-[200px] truncate">
            {filter.count} of {filter.total} goals · {filter.title}
          </span>
          <X size={13} />
        </Button>
      ) : null}
      {ghostCount > 0 ? (
        <Button variant="tint" tone="lav" size="sm" onClick={onClassify} className="shrink-0 lg:ml-auto">
          <Sparkles size={13} />
          Classify {ghostCount}
        </Button>
      ) : null}
    </div>
  );
}

/** "72% logged so far"; opens the whole summary card under it. */
function SummaryChip({ summary }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (!ref.current?.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  const { weighted, logged, unmeasured, counts } = summary;
  const line = loggedLine(logged);
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex h-9 max-w-full items-center gap-2 rounded-[var(--radius-pill)] bg-card px-4 text-[13px] text-muted-fg transition-colors hover:bg-card-alt"
      >
        <span className="font-extrabold tabular-nums text-fg">{weighted == null ? "—" : `${weighted}%`}</span>
        <span className="truncate" title={line || undefined}>
          {weighted == null ? "nothing due yet" : "logged so far"}
        </span>
        <ChevronDown size={13} aria-hidden="true" className={cn("shrink-0 transition-transform", open && "rotate-180")} />
      </button>
      {open ? (
        <div
          className="absolute left-0 top-full z-20 mt-2 w-[min(480px,calc(100vw-32px))] rounded-[var(--radius-xl)]"
          style={{ boxShadow: "var(--shadow-float)" }}
        >
          <GoalsSummary weighted={weighted} logged={logged} unmeasured={unmeasured} counts={counts} />
        </div>
      ) : null}
    </div>
  );
}
