"use client";

/**
 * The goal's cadence windows as a grid of labelled cells: what is logged, what
 * is missed, which one is now, and (the line under a cell) how it was graded.
 * Picking a cell opens that window's form beside it. Windows from before the
 * tracker existed fold behind one control; they were never owed, but can
 * still be backfilled.
 */

import { useState } from "react";
import { Button } from "@/components/ui";
import { partlyWords, periodWords, windowCellTitle } from "@/features/goal-inputs";
import { cn } from "@/lib/cn";
import { tierColor, windowTier } from "./flow-row-meta";

/** Past this many windows (a daily goal) cells shrink and drop their labels. */
const LABELLED = 60;

const CELL = {
  filled: "bg-ink text-ink-on",
  owed: "bg-peach text-peach-ink",
  current: "bg-track text-fg",
  settled: "bg-track text-muted-fg opacity-60",
  future: "border border-line bg-card text-muted-fg",
  before: "border border-line bg-card text-muted-fg opacity-70",
};

const shortLabel = (label) => String(label || "").replace(/^Week /, "W");

export function GoalWindows({ goalId, cyc, partly, fillable, openKeys, onPick }) {
  const [showEarlier, setShowEarlier] = useState(false);
  const all = cyc?.windows || [];
  if (all.length === 0) return null;
  const small = all.length > LABELLED;
  const many = periodWords(cyc.cadence)[1];
  const earlier = all.filter((w) => w.state === "before").length;
  const cells = all
    .map((w, i) => ({ w, now: i === cyc.currentIndex }))
    .filter(({ w }) => w.state !== "before" || showEarlier || openKeys.has(w.key));

  return (
    <>
      <div
        role="group"
        aria-label="Windows of this cycle"
        className={cn("grid", small ? "gap-1" : "gap-2")}
        style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${small ? 24 : 56}px, 1fr))` }}
      >
        {cells.map(({ w, now }) => {
          const line = tierColor(windowTier(goalId, w.key));
          const part = partly?.get(w.key);
          const open = openKeys.has(w.key);
          const props = {
            title: part ? `${w.label} · ${partlyWords(part)}${now ? " · now" : ""}` : windowCellTitle(w, w.state, now),
            className: cn(
              "relative flex items-center justify-center overflow-hidden font-extrabold tabular-nums",
              small ? "h-6 rounded-[6px] text-[11px]" : "h-11 rounded-[var(--radius-lg)] text-[12.5px]",
              part ? "bg-lemon text-lemon-ink" : CELL[w.state] || CELL.future,
              now ? "outline outline-2 outline-offset-2 outline-ink" : open ? "opacity-100 ring-2 ring-inset ring-ink" : "",
            ),
          };
          const inner = (
            <>
              <span className={small ? "sr-only" : "truncate px-1"}>{shortLabel(w.label)}</span>
              {small && w.state === "owed" ? <span aria-hidden="true">!</span> : null}
              {line ? (
                <span aria-hidden="true" className="absolute inset-x-2 bottom-1 h-[3px] rounded-full" style={{ background: line }} />
              ) : null}
            </>
          );
          return fillable && w.state !== "future" ? (
            <button key={w.key} type="button" onClick={() => onPick(w, now)} aria-label={props.title} aria-pressed={open} {...props}>
              {inner}
            </button>
          ) : (
            <span key={w.key} {...props}>
              {inner}
            </span>
          );
        })}
      </div>
      {earlier > 0 ? (
        <div className="mt-2 flex flex-wrap items-center gap-x-2 text-[12px] text-muted-fg">
          {fillable ? (
            <Button variant="ghost" size="sm" className="-ml-3 px-3 text-[12px]" aria-expanded={showEarlier} onClick={() => setShowEarlier((v) => !v)}>
              {showEarlier ? `Hide earlier ${many}` : `Backfill earlier ${many} (${earlier})`}
            </Button>
          ) : (
            <span>Earlier {many} aren&apos;t counted</span>
          )}
        </div>
      ) : null}
    </>
  );
}
