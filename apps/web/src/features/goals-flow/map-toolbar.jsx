"use client";

/**
 * What can be done about the map as a whole, only while there is something to
 * do: show the other objectives again, and set up the goals still to classify.
 */

import { Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui";

const FLOATS = "h-11 shrink-0 shadow-[var(--shadow-card)]";

export function MapToolbar({ ghostCount, onClassify, filter, onClearFilter }) {
  return (
    <>
      {filter ? (
        <Button variant="ink" size="sm" className={FLOATS} onClick={onClearFilter} aria-label={`Clear the objective filter (${filter.title})`}>
          <span className="max-w-[180px] truncate">
            {filter.count} of {filter.total} goals · {filter.title}
          </span>
          <X size={13} />
        </Button>
      ) : null}
      {ghostCount > 0 ? (
        <Button variant="tint" tone="lav" size="sm" className={FLOATS} onClick={onClassify}>
          <Sparkles size={13} />
          {ghostCount === 1 ? "Set up 1 tracker" : `Set up ${ghostCount} trackers`}
        </Button>
      ) : null}
    </>
  );
}
