/**
 * How far along a goal is: its periods as counts and runs, the days left,
 * and an automatic goal's latest saved reading. Pure, and the one place the
 * cards' and the text version's numbers come from.
 */

import { sundayOnOrBeforeUtc } from "@espace-devhub/shared/goal-specs";
import type { GoalPeriod, PeriodState } from "../manager/goal-health.js";
import type { SnapshotView } from "./data.js";

export interface PeriodCounts {
  logged: number;
  missing: number;
  upcoming: number;
  total: number;
}

/** Neighbouring periods that mean the same thing, as one stretch of days. */
export interface Run {
  state: "logged" | "missing" | "upcoming" | "optional";
  start: string;
  end: string;
}

export interface Reading {
  text: string;
  /** The week it was saved in ("W51"), or the day of a review packet. */
  asOf: string;
}

export interface ReadingSource {
  widget: string;
  labelMode: string | null;
}

const MEANING: Record<PeriodState, Run["state"]> = {
  filled: "logged",
  settled: "logged",
  owed: "missing",
  current: "upcoming",
  future: "upcoming",
  before: "optional",
};

/**
 * Most trackers run over the whole calendar year, even when the goal ends
 * sooner: a period that hasn't been due yet and starts after the goal ends
 * is not "still to come". Owed periods stay, so "missing" always matches the
 * goal's status.
 */
export function visiblePeriods(periods: GoalPeriod[], dueDate: string): GoalPeriod[] {
  if (!dueDate) return periods;
  return periods.filter((p) => MEANING[p.state] !== "upcoming" || p.start <= dueDate);
}

export function periodCounts(periods: GoalPeriod[]): PeriodCounts {
  const count = (state: Run["state"]) => periods.filter((p) => MEANING[p.state] === state).length;
  const [logged, missing, upcoming] = [count("logged"), count("missing"), count("upcoming")];
  return { logged, missing, upcoming, total: logged + missing + upcoming };
}

export function runsOf(periods: GoalPeriod[]): Run[] {
  const runs: Run[] = [];
  for (const p of periods) {
    const state = MEANING[p.state];
    const last = runs.at(-1);
    if (last?.state === state) last.end = p.end;
    else runs.push({ state, start: p.start, end: p.end });
  }
  return runs;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole UTC days from today to a YYYY-MM-DD day; negative once it's past. */
export function dayDiff(isoDate: string, now: Date): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null;
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const due = Date.parse(`${isoDate}T00:00:00.000Z`);
  return Number.isNaN(due) ? null : Math.round((due - today) / DAY_MS);
}

const WORDS: Record<string, "week" | "month" | "quarter"> = { weekly: "week", monthly: "month", quarterly: "quarter" };

/** What to call a period: the goals' own word, or "check-in" when they differ. */
export function periodWord(cadences: Array<string | null>): "week" | "month" | "quarter" | "check-in" {
  const used = new Set(cadences.filter((c): c is string => c !== null));
  const [only] = used;
  return (used.size === 1 && WORDS[only!]) || "check-in";
}

// A snapshot stores a bare number, so its unit comes from the tracker. A kind
// that isn't listed (a scorecard's score) shows its number without one.
const UNITS: Record<string, string> = {
  FIRST_PASS_RATE: "%",
  LINKAGE: "%",
  ASSISTED_SHARE: "%",
  LABEL_SHARE: "%",
  DEFECT_RATE: "%",
  TICKET_TYPE_SHARE: "%",
  BUILD_PASS_RATE: "%",
  MERGED_COUNT: " merged PRs",
  TURNAROUND: " h",
  RESTORE_TIME: " min",
  REVIEW_ROUNDS: " comments a PR",
  LEAD_TIME: " min",
  DEPLOY_FREQUENCY: " deploys",
};

/**
 * Kinds whose saved number counts something else: a ticket-cycle week holds
 * how many tickets were looked at, a code-rubric week how many PRs. Mirrors
 * `hasOwnNumber` in apps/web/src/features/goals-flow/goal-copy.js.
 */
const COUNTS_ONLY: Record<string, string> = {
  TICKET_CYCLE: "Each saved week holds how many tickets were counted, not the goal's own number.",
  CODE_RUBRIC: "Each saved week holds how many pull requests were graded, not the goal's own number.",
};

function unitOf({ widget, labelMode }: ReadingSource): string {
  if (labelMode === "count" && widget.endsWith("_SHARE")) return " PRs";
  return UNITS[widget] ?? "";
}

/** "W02-2026" as a number that sorts by year, then week. */
function weekOrder(week: string): number {
  const m = /^W(\d+)-(\d{4})$/.exec(week);
  return m ? Number(m[2]) * 100 + Number(m[1]) : 0;
}

/** The Sunday a week key ("W51-2026") starts on, in ms; null for anything else. */
export function weekStart(week: string): number | null {
  const m = /^W(\d+)-(\d{4})$/.exec(week);
  return m ? sundayOnOrBeforeUtc(Date.UTC(Number(m[2]), 0, 1)) + (Number(m[1]) - 1) * 7 * DAY_MS : null;
}

export interface SavedReadings {
  /** Every saved week with a number, oldest first, written with its unit. */
  weeks: Array<{ week: string; value: number; text: string }>;
  /** Why the saved numbers can't be compared with the goal, if they can't. */
  note: string | null;
}

/** What the weekly snapshots hold for an automatic goal; null for a goal logged by hand. */
export function savedReadings(goalId: string, source: ReadingSource | null, snapshots: readonly SnapshotView[]): SavedReadings | null {
  if (!source) return null;
  const note = COUNTS_ONLY[source.widget] ?? null;
  if (note) return { weeks: [], note };
  const unit = unitOf(source);
  const weeks = snapshots
    .flatMap((s) => {
      const value = (s.goalReadings[goalId] as { cumulative?: unknown } | undefined)?.cumulative;
      if (typeof value !== "number" || !Number.isFinite(value)) return [];
      const rounded = Math.round(value * 10) / 10;
      return [{ week: s.week, value: rounded, text: `${rounded}${unit}` }];
    })
    .sort((a, b) => weekOrder(a.week) - weekOrder(b.week));
  return { weeks, note: null };
}

/** An automatic goal's newest saved value, or null when there is none to trust. */
export function latestReading(
  goalId: string,
  source: ReadingSource | null,
  snapshots: SnapshotView[],
  packet: { reading: string | null; asOf: string | null },
): Reading | null {
  const newest = savedReadings(goalId, source, snapshots)?.weeks.at(-1);
  if (!source) return null;
  const savedAt = snapshots.find((s) => s.week === newest?.week)?.capturedAt ?? "";
  if (packet.reading && packet.asOf && packet.asOf > savedAt) {
    return { text: packet.reading, asOf: packet.asOf.slice(0, 10) };
  }
  return newest ? { text: newest.text, asOf: newest.week.split("-")[0]! } : null;
}
