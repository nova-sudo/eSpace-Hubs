"use client";

/**
 * The one row of controls over the map: how the cycle stands (opens the full
 * summary), the objective the map is narrowed to, and goals still to classify, and the same goals in the other two views.
 */

import { useEffect, useRef, useState } from "react";
import { ChevronDown, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui";
import { isMeasurable, loggedLine } from "@/features/goal-inputs";
import { cn } from "@/lib/cn";
import { GoalsSummary } from "./goals-overview";
import { GoalsViewSwitch } from "./goals-view-switch";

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
        <Button variant="tint" tone="lav" size="sm" onClick={onClassify} className="shrink-0">
          <Sparkles size={13} />
          {ghostCount === 1 ? "Set up 1 tracker" : `Set up ${ghostCount} trackers`}
        </Button>
      ) : null}
      <GoalsViewSwitch view="map" className="lg:ml-auto" />
    </div>
  );
}

/** "72% of what was due is logged, 9 goals not in it"; opens the whole summary card under it. */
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
  const out = counts.filter((c) => !isMeasurable(c.status) || c.status === "not-connected").reduce((n, c) => n + c.count, 0);
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex min-h-9 max-w-full items-center gap-2 rounded-[18px] bg-card px-4 py-1.5 text-left text-[13px] text-muted-fg transition-colors hover:bg-card-alt"
      >
        {weighted == null ? null : <span className="font-extrabold tabular-nums text-fg">{weighted}%</span>}
        <span className="min-w-0" title={line || undefined}>
          {weighted == null ? "Nothing due yet" : "of what was due is logged"}
          {out > 0 ? `, ${out} ${out === 1 ? "goal" : "goals"} not in it` : ""}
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
