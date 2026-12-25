"use client";

/**
 * The always-on top of the Goals page: one summary row, then one tile per
 * objective.
 *
 * The summary row states the one headline — "Logged so far": of what was
 * due, how much is logged — and names the goals that aren't in it.
 *
 * Each tile's ring thickness carries that objective's weightage. The badge is
 * the objective's WEAKEST child; the ring is the AVERAGE of its children. A
 * tile is one button: it filters the view below to that objective (again
 * clears it). It doesn't list its goals: the list right under it does.
 */

import { Badge, ProgressRing, ProgressSummary } from "@/components/ui";
import { loggedLine } from "@/features/goal-inputs";
import { cn } from "@/lib/cn";
import { ASSIGNED_ROOT_ID } from "@espace-devhub/shared/goal-specs";
import { AssignedBadge } from "@/features/assigned-goals";

const HEADLINE_HELP =
  "Of the check-ins that were due so far, how many you logged (or marked as nothing to report), weighted by each objective's share. Weeks before a tracker existed and weeks still to come never count. Up to date means everything due is logged; whether the target is met is said separately on each goal. Your grade is separate too, on each goal's achievement levels.";

/**
 * The headline — "Logged so far", the SAME number Home leads with (both read
 * goal-inputs `loggedPercent`), plus the line naming what isn't in it.
 */
export function GoalsSummary({ weighted, logged, unmeasured, counts }) {
  // The Home layout (components/ui ProgressSummary): headline + badges, then
  // the bar with its note at full width — both pages read the same.
  return (
    <ProgressSummary
      percent={weighted}
      detail={loggedLine(logged)}
      counts={counts}
      note={unmeasured ?? "Every goal with a tracker is in this number."}
      help={HEADLINE_HELP}
      emptyBadge="No goals yet"
    />
  );
}

export function ObjectiveTiles({ rows, selectedId, onSelect }) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {rows.map((row) => {
        const selected = selectedId === row.l1.id;
        // Assigned (shared) goals weigh nothing in the owner's cycle — show no weight.
        const shared = row.l1.id === ASSIGNED_ROOT_ID;
        const weight = shared ? null : row.l1.weightage;
        const title = row.l1.title || "(untitled)";
        const pct = row.rollup.pct;
        const n = row.l2s.length;
        return (
          <button
            key={row.l1.id}
            type="button"
            data-fly
            onClick={() => onSelect(row.l1.id)}
            aria-pressed={selected}
            title={title}
            className={cn(
              "flex min-w-0 items-center gap-3.5 rounded-[var(--radius-xl)] bg-card p-4 text-left shadow-[var(--shadow-card)] transition-colors hover:bg-card-alt",
              selected ? "ring-2 ring-ink" : "",
            )}
          >
            <ProgressRing
              value={pct ?? 0}
              weight={weight}
              size={52}
              label={pct == null ? "No check-ins due yet" : `${pct} percent logged`}
            >
              {pct ?? "—"}
            </ProgressRing>
            <span className="flex min-w-0 flex-1 flex-col items-start gap-1.5">
              <span className="line-clamp-2 text-[13.5px] font-bold leading-[1.35] tracking-[-0.01em] text-fg">
                {title}
              </span>
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                {shared ? (
                  <AssignedBadge names={row.l2s.map((x) => x.goal?.assigned?.byName)} />
                ) : (
                  <Badge tone={row.rollup.tone}>{row.rollup.label}</Badge>
                )}
                {row.rollup.offTarget > 0 ? <Badge tone="lemon">{row.rollup.offTarget} off target</Badge> : null}
                <span className="text-[12px] text-muted-fg">
                  {n} goal{n === 1 ? "" : "s"}
                  {weight != null ? ` · ${weight}% weight` : ""}
                </span>
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
