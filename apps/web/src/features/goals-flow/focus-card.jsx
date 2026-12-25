"use client";

/**
 * A goal the agent brought forward: the same facts as its card on the map,
 * with room for its target and due date, and only as tall as they need. Pressing it opens the goal's page.
 */

import Link from "next/link";
import { Card, Loader, usePieceLink } from "@/components/ui";
import { useHubLink } from "@/features/hubs";
import { cn } from "@/lib/cn";
import { chartTarget } from "./chart-points";
import { dueLine, goalTitle, unitOf, weightLine } from "./goal-copy";
import { GoalTags, standsFor, toneColor } from "./map-cards";
import { goalPath, useGoalRows } from "./use-goal-rows";

const OPS = { ">=": "at least", "<=": "at most", "=": "exactly" };
const SURFACE = "flex flex-col overflow-hidden rounded-[var(--radius-xl)] bg-card p-6 shadow-[var(--shadow-card)]";

function targetLine(spec) {
  const target = chartTarget(spec);
  if (!target) return null;
  const n = `${target.value}${unitOf(spec)}`;
  return OPS[target.op] ? `${OPS[target.op]} ${n}` : n;
}

export function GoalFocusCard({ item, href, style, className, compact = false, ref }) {
  const { goal, spec, status, invalidSpec } = item;
  const target = targetLine(spec);
  const when = compact ? dueLine(goal) : weightLine(goal);
  const open = usePieceLink(href);
  return (
    <Link ref={ref} href={href} onClick={open} data-goal-row={goal.id} style={style} className={cn(SURFACE, compact && "p-5", "@container transition-colors hover:bg-card-alt", className)}>
      {/* In a wide column the two halves stand beside each other, so what comes under it stays in view. */}
      <span className="flex flex-col gap-x-8 gap-y-3 @min-[600px]:flex-row">
        <span className="block min-w-0 @min-[600px]:flex-1">
          <span className="flex min-w-0 items-start gap-2.5">
            <span
              aria-hidden="true"
              className="mt-2 h-2.5 w-2.5 shrink-0 rounded-full"
              style={{ background: invalidSpec ? "var(--peach-text)" : toneColor(status.tone) }}
            />
            <span className={cn("min-w-0 break-words text-[20px] font-extrabold leading-[1.25] tracking-[-0.02em] text-fg", compact ? "line-clamp-2" : "line-clamp-3")}>{goalTitle(item)}</span>
          </span>
          <span className="mt-3 flex min-w-0 flex-wrap gap-1.5">
            <GoalTags item={item} />
          </span>
        </span>
        <span className="block min-w-0 @min-[600px]:flex-1">
          <span className={cn("text-[14px] leading-[1.5] text-fg", compact ? "line-clamp-2" : "line-clamp-4")}>{standsFor(item)}</span>
          <span className="mt-3 flex flex-wrap gap-x-4 gap-y-0.5 text-[13px] text-muted-fg empty:hidden">
            {target ? <span>Target: {target}</span> : null}
            {when ? <span>{when}</span> : null}
          </span>
        </span>
      </span>
    </Link>
  );
}

/** A goal that was named but isn't there any more. */
export function GoneGoal({ style, className, ref }) {
  return (
    <div ref={ref} style={style} className={cn(SURFACE, "justify-center text-[14px] text-muted-fg", className)}>
      This goal is no longer there.
    </div>
  );
}

/** The same card on a page that hasn't loaded the goals itself. */
export function GoalFocusById({ goalId }) {
  const link = useHubLink();
  const { rows, ready, loadError, retryLoad } = useGoalRows();
  const item = rows.flatMap((r) => r.l2s).find((i) => i.goal.id === goalId);
  if (item) return <GoalFocusCard item={item} href={link(goalPath(goalId))} />;
  if (ready) return <GoneGoal />;
  return (
    <Card padding={24} className="flex min-h-[150px] items-center gap-3 text-[13.5px] text-muted-fg">
      {loadError ? (
        <>
          <span role="alert">Couldn&apos;t load this goal.</span>
          <button type="button" onClick={retryLoad} className="min-h-11 font-bold text-fg underline">
            Try again
          </button>
        </>
      ) : (
        <Loader label="Loading the goal" />
      )}
    </Card>
  );
}
