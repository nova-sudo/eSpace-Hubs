"use client";

/**
 * A goal the agent brought forward: the same facts as its card on the map,
 * with room for its target and due date. Pressing it opens the goal's page.
 */

import Link from "next/link";
import { Card, Loader, usePieceLink } from "@/components/ui";
import { useHubLink } from "@/features/hubs";
import { cn } from "@/lib/cn";
import { chartTarget } from "./chart-points";
import { dueLine, goalTitle, unitOf, weightLine } from "./goal-copy";
import { GoalTags, standsFor, toneColor } from "./map-cards";
import { goalPath, useGoalRows } from "./use-goal-rows";

const OPS = { ">=": "At least", "<=": "At most", "=": "Exactly" };
const SURFACE = "flex flex-col overflow-hidden rounded-[var(--radius-xl)] bg-card p-6 shadow-[var(--shadow-card)]";

function targetLine(spec) {
  const target = chartTarget(spec);
  if (!target) return null;
  const n = `${target.value}${unitOf(spec)}`;
  return OPS[target.op] ? `${OPS[target.op]} ${n}` : n;
}

export function GoalFocusCard({ item, href, style, className, compact = false }) {
  const { goal, spec, status, invalidSpec } = item;
  const target = targetLine(spec);
  const when = compact ? dueLine(goal) : weightLine(goal);
  const open = usePieceLink(href);
  return (
    <Link href={href} onClick={open} data-goal-row={goal.id} style={style} className={cn(SURFACE, compact && "p-5", "transition-colors hover:bg-card-alt", className)}>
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
      <span className={cn("text-[14px] leading-[1.5] text-fg", compact ? "mt-3 line-clamp-2" : "mt-4 line-clamp-4")}>{standsFor(item)}</span>
      <span className="mt-auto flex flex-col gap-0.5 pt-3 text-[13px] text-muted-fg">
        {target ? <span>Target: {target}</span> : null}
        {when ? <span>{when}</span> : null}
      </span>
    </Link>
  );
}

/** A goal that was named but isn't there any more. */
export function GoneGoal({ style, className }) {
  return (
    <div style={style} className={cn(SURFACE, "justify-center text-[14px] text-muted-fg", className)}>
      This goal is no longer there.
    </div>
  );
}

/** The same card on a page that hasn't loaded the goals itself. */
export function GoalFocusById({ goalId }) {
  const link = useHubLink();
  const { rows, ready, loadError, retryLoad } = useGoalRows();
  const item = rows.flatMap((r) => r.l2s).find((i) => i.goal.id === goalId);
  if (item) return <GoalFocusCard item={item} href={link(goalPath(goalId))} className="min-h-[260px]" />;
  if (ready) return <GoneGoal className="min-h-[120px]" />;
  return (
    <Card padding={24} className="flex min-h-[260px] items-center gap-3 text-[13.5px] text-muted-fg">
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
