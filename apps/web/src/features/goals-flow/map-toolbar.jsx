"use client";

/**
 * The one row of controls over the map: how the cycle stands (opens the full
 * summary), then the page's actions. Timeline and Board are their own page.
 */

import { useEffect, useRef, useState } from "react";
import { ChevronDown, Sparkles, X } from "lucide-react";
import { Badge, Button, SegmentedControl } from "@/components/ui";
import { loggedLine } from "@/features/goal-inputs";
import { cn } from "@/lib/cn";
import { GoalsSummary } from "./goals-overview";

const VIEWS = [
  { value: "map", label: "Map" },
  { value: "timeline", label: "Timeline" },
  { value: "board", label: "Board" },
];

export function MapToolbar({
  summary,
  owedCount,
  ghostCount,
  owedOnly,
  onToggleOwed,
  onClassify,
  onView,
  evidenceOpen,
  onEvidence,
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
      <div className="flex min-w-0 max-w-full items-center gap-2 overflow-x-auto [scrollbar-width:none] lg:ml-auto [&::-webkit-scrollbar]:hidden">
        {ghostCount > 0 ? (
          <Button variant="tint" tone="lav" size="sm" onClick={onClassify} className="shrink-0">
            <Sparkles size={13} />
            Classify {ghostCount}
          </Button>
        ) : null}
        <Button
          variant={owedOnly ? "ink" : "soft"}
          size="sm"
          onClick={onToggleOwed}
          aria-pressed={owedOnly}
          title="Only goals with a missed window — one that ended without an entry"
          className={cn("shrink-0", owedOnly ? "" : "bg-card")}
        >
          Missed only
          {owedCount > 0 ? <Badge tone="peach">{owedCount}</Badge> : null}
        </Button>
        <SegmentedControl
          ariaLabel="Goals view"
          as="radiogroup"
          options={VIEWS}
          value="map"
          onChange={onView}
          size="sm"
          className="shrink-0"
        />
        <Button
          variant={evidenceOpen ? "ink" : "soft"}
          size="sm"
          onClick={onEvidence}
          aria-expanded={evidenceOpen}
          className={cn("shrink-0", evidenceOpen ? "" : "bg-card")}
        >
          Evidence
        </Button>
      </div>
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
