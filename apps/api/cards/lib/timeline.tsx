/** How far along a goal is: its periods, the time left and its level. */

import type { GoalPeriod } from "../../src/modules/manager/goal-health.js";
import { periodCounts, type Run } from "../../src/modules/mcp/timeline.js";
import { TIERS, type Tier } from "./goals.js";

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** "8 days left", "Ends today", "Ended 3 days ago", or "" when there is no end date. */
export function daysLeftText(days: number | null): string {
  if (days === null) return "";
  if (days === 0) return "Ends today";
  return days > 0 ? `${plural(days, "day")} left` : `Ended ${plural(-days, "day")} ago`;
}

const LOOK: Record<GoalPeriod["state"], { look: string; mark: string }> = {
  filled: { look: "logged", mark: "✓" },
  settled: { look: "logged", mark: "✓" },
  owed: { look: "missing", mark: "!" },
  current: { look: "now", mark: "•" },
  future: { look: "ahead", mark: "" },
  before: { look: "optional", mark: "" },
};

/** One box per period, 12 to a row. Read out as one sentence. */
export function PeriodGrid({ periods }: { periods: GoalPeriod[] }) {
  if (periods.length === 0) return null;
  const { logged, missing, upcoming } = periodCounts(periods);
  const names = periods.filter((p) => p.state === "owed").map((p) => p.label).join(", ");
  const label = `${logged} logged, ${missing} missing${names ? ` (${names})` : ""}, ${upcoming} still to come`;
  return (
    <div class="periods" role="img" aria-label={label}>
      {periods.map((p) => <span key={p.key} class={LOOK[p.state].look}>{LOOK[p.state].mark}</span>)}
    </div>
  );
}

const day = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 86_400_000;

/**
 * A goal on an axis of days, with a line for today. "periods" draws runs of
 * logged, missing and upcoming time; "elapsed" only shows time passed between
 * `from` and `to`, for goals with no periods. Nothing when the axis is empty.
 * Spans throughout, so it can sit inside a button.
 */
export function TimelineBar({ start, end, today, runs, kind, label, from = start, to = end }: {
  start: string;
  end: string;
  today: string;
  runs: Run[] | null;
  kind: "periods" | "elapsed";
  label: string;
  from?: string;
  to?: string;
}) {
  if (!(day(start) < day(end))) return null;
  const length = day(end) + 1 - day(start);
  const at = (d: number) => Math.min(100, Math.max(0, ((d - day(start)) / length) * 100));
  // `last` is included, so a stretch ends where the next day begins.
  const place = (first: number, last: number) => ({ left: `${at(first)}%`, width: `${at(last + 1) - at(first)}%` });
  const now = day(today);
  const known = day(from) <= day(to);
  return (
    <span class="bar" role="img" aria-label={label}>
      <span class="bar-track">
        {kind === "periods"
          ? (runs ?? []).map((r) => <span key={`${r.state}${r.start}`} class={r.state} style={place(day(r.start), day(r.end))} />)
          : known && (
            <>
              <span class="upcoming" style={place(day(from), day(to))} />
              {now > day(from) && <span class="elapsed" style={place(day(from), Math.min(now - 1, day(to)))} />}
            </>
          )}
      </span>
      {now >= day(start) && now <= day(end) && <i style={{ left: `${at(now)}%` }} />}
    </span>
  );
}

/** The four levels in order, with the goal's own one named. */
export function TierSteps({ tier }: { tier: Tier | null }) {
  const reached = TIERS.findIndex((t) => t.value === tier);
  return (
    <ol class="tiers" aria-label="Level">
      {TIERS.map((t, i) => (
        <li key={t.value} class={i === reached ? `on t-${t.tone}` : i < reached ? "past" : undefined}
          aria-current={i === reached ? "step" : undefined}>
          {t.label}
        </li>
      ))}
    </ol>
  );
}
