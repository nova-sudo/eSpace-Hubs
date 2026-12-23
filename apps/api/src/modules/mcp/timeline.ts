/**
 * How far along a goal is: its periods as counts and runs, the days left,
 * and an automatic goal's latest saved reading. Pure, and the one place the
 * cards' and the text version's numbers come from.
 */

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

// A snapshot stores a bare number, so its unit comes from the tracker. One
// that isn't listed has no certain unit and shows no number.
const UNITS: Record<string, string> = {
  FIRST_PASS_RATE: "%",
  LINKAGE: "%",
  ASSISTED_SHARE: "%",
  LABEL_SHARE: "%",
  DEFECT_RATE: "%",
  MERGED_COUNT: " merged PRs",
  TURNAROUND: " h",
  RESTORE_TIME: " min",
  REVIEW_ROUNDS: " comments a PR",
};

function unitOf({ widget, labelMode }: ReadingSource): string | undefined {
  if (labelMode === "count" && (widget === "ASSISTED_SHARE" || widget === "LABEL_SHARE")) return " PRs";
  return UNITS[widget];
}

/** "W02-2026" as a number that sorts by year, then week. */
function weekOrder(week: string): number {
  const m = /^W(\d+)-(\d{4})$/.exec(week);
  return m ? Number(m[2]) * 100 + Number(m[1]) : 0;
}

/** An automatic goal's newest saved value, or null when there is none to trust. */
export function latestReading(
  goalId: string,
  source: ReadingSource | null,
  snapshots: SnapshotView[],
  packet: { reading: string | null; asOf: string | null },
): Reading | null {
  if (!source) return null;
  const unit = unitOf(source);
  const newest = unit === undefined ? undefined : snapshots
    .map((s) => ({ s, value: (s.goalReadings[goalId] as { cumulative?: unknown } | undefined)?.cumulative }))
    .filter((x): x is { s: SnapshotView; value: number } => typeof x.value === "number" && Number.isFinite(x.value))
    .sort((a, b) => weekOrder(b.s.week) - weekOrder(a.s.week))[0];
  if (packet.reading && packet.asOf && (!newest || packet.asOf > newest.s.capturedAt)) {
    return { text: packet.reading, asOf: packet.asOf.slice(0, 10) };
  }
  return newest ? { text: `${Math.round(newest.value * 10) / 10}${unit}`, asOf: newest.s.week.split("-")[0]! } : null;
}
