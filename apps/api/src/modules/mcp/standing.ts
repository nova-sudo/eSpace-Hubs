/**
 * Where a goal's own number stands against its target, for the agent's words
 * and the cards. "Up to date" only says the entries are in; without this fact
 * the agent took it for "on track" at 4 of 12.
 *
 * The verdict and its words are the website's own (shared `goalPace`,
 * `paceMeta`), and so is what is counted: this is the API's side of
 * apps/web/src/features/goal-tiers/goal-target.js, so change both together.
 * An automatic goal has only its saved weeks here, and a checklist or a
 * scorecard has no number.
 */

import { buildCycleWindows, composedCycleBounds, goalPace, paceMeta, type GoalPace } from "@espace-devhub/shared/goal-specs";
import { readingSource, specVariant } from "../manager/goal-health.js";
import type { GoalTreeView, McpData, RawEntry, SnapshotView } from "./data.js";
import { savedReadings, weekStart, type SavedReadings } from "./timeline.js";
import type { McpPrincipal } from "./tokens.js";

const DAY = 86_400_000;

type Spec = Record<string, unknown>;
type Obj = Record<string, unknown> | undefined;
export type Target = { op: string; value: number };

/** The number and what it is held against. `span` is what it covers, for a number that adds up. */
export interface Fact {
  have: number;
  unit: string;
  start?: number;
  end?: number;
  span?: "cycle" | "week" | "two weeks" | "month" | "quarter" | "year" | "period";
  /** A rolling stretch: only the last so many days count. */
  days?: number;
  /** The target is a budget being used up. */
  budget?: boolean;
}

export interface TargetStanding {
  have: number;
  need: number;
  op: string;
  /** "" when the number has none. */
  unit: string;
  verdict: GoalPace["verdict"];
  label: string;
  tone: ReturnType<typeof paceMeta>["tone"];
  /** What a number that adds up covers; null for a rate, a rating or an average. */
  span: NonNullable<Fact["span"]> | null;
  /** "Behind target: 4 of 12 sessions." */
  text: string;
}

const finite = (v: unknown): number | null => (v !== null && v !== "" && Number.isFinite(Number(v)) ? Number(v) : null);

/** The number a good reading reaches: the tracker's target, else its first level. */
export function numericTarget(spec: Spec | null): Target | null {
  const target = ((spec?.source as Obj)?.target ?? (spec?.manual as Obj)?.target) as { op?: unknown; value?: unknown } | undefined;
  const value = finite(target?.value ?? null);
  if (value !== null) return typeof target?.op === "string" ? { op: target.op, value } : null;
  const scale = spec?.tierScale as Obj;
  const achieved = finite(scale?.achieved ?? null);
  return achieved === null ? null : { op: scale?.direction === "lower" ? "<=" : ">=", value: achieved };
}

export const manualUnit = (spec: Spec | null): string => {
  const unit = (spec?.tierScale as Obj)?.unit ?? (spec?.manual as Obj)?.unit;
  return typeof unit === "string" ? unit.trim() : "";
};

const SPANS: Record<string, Fact["span"]> = { daily: "period", weekly: "week", biweekly: "two weeks", monthly: "month", quarterly: "quarter", yearly: "year" };
const PERIOD_DAYS: Record<string, number> = {
  daily: 1, day: 1, weekly: 7, week: 7, biweekly: 14, monthly: 30, month: 30, quarterly: 90, quarter: 90,
  yearly: 365, annual: 365, annually: 365, year: 365,
};
export const DURATIONS = /^(m|mins?|minutes?|h|hrs?|hours?|s|secs?|seconds?)$/i;

/** The counter's own period now, or null when it counts over the whole cycle. */
export function counterWindow(spec: Spec, now: number): { start: number; end: number } | null {
  const cadence = (spec.manual as Obj)?.cadence;
  if (typeof cadence !== "string") return null;
  const cycle = buildCycleWindows({ entries: [], cadence, now, ...composedCycleBounds(spec) }) as {
    mode?: string; windows?: Array<{ start: number; end: number }>; currentIndex?: number;
  };
  return cycle.mode === "pip" ? null : (cycle.windows?.[cycle.currentIndex ?? -1] ?? null);
}

function cycleSpan(spec: Spec, entries: RawEntry[], dueDate: string | null, now: number) {
  const bounds = composedCycleBounds(spec) as { cycleStart?: number; trackingStart?: number };
  const due = dueDate ? Date.parse(dueDate) : NaN;
  const year = new Date(now).getUTCFullYear();
  return {
    start: Math.min(bounds.trackingStart ?? bounds.cycleStart ?? Date.UTC(year, 0, 1), ...entries.map((e) => e.ts)),
    end: Number.isFinite(due) ? due + DAY : Date.UTC(year + 1, 0, 1),
    span: "cycle" as const,
  };
}

const sum = (entries: RawEntry[]) => entries.reduce((n, e) => n + (Number(e.value) || 0), 0);

/** Incidents in the target's period: how long things were down, or how many there were. */
function incidents(spec: Spec, entries: RawEntry[], now: number): Fact | null {
  const manual = spec.manual as Obj;
  const unit = manualUnit(spec) || "minutes";
  const counts = !DURATIONS.test(unit);
  const period = String((manual?.target as Obj)?.period ?? manual?.cadence ?? "").toLowerCase();
  const days = PERIOD_DAYS[period];
  const inPeriod = days ? entries.filter((e) => e.ts >= now - days * DAY) : entries;
  const values = (list: RawEntry[]) => list.map((e) => (e.value ?? {}) as Record<string, unknown>);
  const happened = values(inPeriod).filter((v) => typeof v.severity === "string");
  // "0 defects" is only a fact once something was delivered to have them.
  if (counts && happened.length === 0 && !values(entries).some((v) => v.severity == null && finite(v.deliverables ?? null) !== null)) return null;
  const down = happened.reduce((n, v) => n + Math.max(0, Number(v.downtime) || 0), 0);
  const word = /^(week|month|quarter|year)/.exec(period)?.[1] as Fact["span"];
  return { have: counts ? happened.length : down, unit, budget: true, days, span: days ? (word ?? SPANS[period] ?? "period") : "cycle" };
}

/** What the entries add up to now, or the latest of them. `entries` in any order. */
export function logged(spec: Spec, entries: RawEntry[], dueDate: string | null, now: number): Fact | null {
  if (entries.length === 0) return null;
  const last = () => entries.reduce((a, b) => (b.ts > a.ts ? b : a));
  const unit = manualUnit(spec);
  switch (spec.widget) {
    case "COUNTER": {
      const w = counterWindow(spec, now);
      if (!w) return { have: sum(entries), unit, ...cycleSpan(spec, entries, dueDate, now) };
      const span = SPANS[String((spec.manual as Obj)?.cadence)] ?? "period";
      return { have: sum(entries.filter((e) => e.ts >= w.start && e.ts < w.end)), unit, start: w.start, end: w.end, span };
    }
    case "DATE_LOG":
      return { have: entries.length, unit, ...cycleSpan(spec, entries, dueDate, now) };
    case "SCALE":
      return { have: Number(last().value), unit: "" };
    case "BEFORE_AFTER":
      return { have: Number((last().value as Obj)?.current ?? NaN), unit };
    case "INCIDENT_LOG":
      return incidents(spec, entries, now);
    default:
      return null;
  }
}

const round = (n: number) => Math.round(n * 10) / 10;
/** "%" sticks to the number; a word stands apart. */
export const withUnit = (n: number, unit: string) => {
  const one = n === 1 ? unit.replace(/^([a-z]+[^s])s$/i, "$1") : unit;
  return `${round(n)}${!one || one === "%" ? one : ` ${one}`}`;
};

const LIMITS = new Set(["<=", "<"]);
export const isLimit = (op: string) => LIMITS.has(op);

/** "4 of 12 sessions", "275 minutes, limit 120", "90%, target 95%". */
export function againstTarget(have: number, target: Target, unit: string, adds: boolean): string {
  if (isLimit(target.op)) return `${withUnit(have, unit)}, limit ${withUnit(target.value, unit === "%" ? "%" : "")}`;
  if (adds) return `${round(have)} of ${withUnit(target.value, unit)}`;
  return `${withUnit(have, unit)}, target ${withUnit(target.value, unit === "%" ? "%" : "")}`;
}

/** Automatic numbers that start again each quarter, and the ones that add up over it. */
const QUARTERLY = new Set(["ASSISTED_SHARE", "DEFECT_RATE", "RESTORE_TIME"]);
const ADDS_UP = new Set(["MERGED_COUNT", "DEPLOY_FREQUENCY"]);

function quarterSpan(now: number) {
  const d = new Date(now);
  const m = Math.floor(d.getUTCMonth() / 3) * 3;
  return { start: Date.UTC(d.getUTCFullYear(), m, 1), end: Date.UTC(d.getUTCFullYear(), m + 3, 1) };
}

/** An automatic goal's newest saved week, unless it belongs to a quarter that is over. */
export function measured(spec: Spec, reading: SavedReadings["weeks"][number], now: number): Fact | null {
  const source = spec.source as Obj;
  const quarter = quarterSpan(now);
  if (QUARTERLY.has(String(spec.widget)) && (weekStart(reading.week) ?? 0) + 6 * DAY < quarter.start) return null;
  const fact = { have: reading.value, unit: reading.text.slice(String(reading.value).length).trim() };
  const adds = ADDS_UP.has(String(spec.widget)) || source?.labelMode === "count";
  return adds && source?.window === "quarter" ? { ...fact, ...quarter, span: "quarter" } : fact;
}

/** `saved`: an automatic goal's saved weeks; null for a goal logged by hand. */
export function targetStanding({ spec, entries, saved, dueDate, now }: {
  spec: Spec | null;
  entries: RawEntry[];
  saved: SavedReadings | null;
  dueDate: string | null;
  now: number;
}): TargetStanding | null {
  const target = numericTarget(spec);
  // A saved lead time may be in minutes, hours or days: say nothing.
  if (!spec || !target || spec.widget === "LEAD_TIME") return null;
  const reading = saved?.weeks.at(-1);
  if (saved && !reading) return null;
  const fact = reading ? measured(spec, reading, now) : logged(spec, entries, dueDate, now);
  const pace = fact && goalPace({ have: fact.have, start: fact.start, end: fact.end, target, now });
  if (!fact || !pace) return null;
  const { label, tone } = paceMeta(pace.verdict, { op: target.op, budget: fact.budget });
  const number = againstTarget(pace.have, target, fact.unit, fact.span !== undefined);
  return {
    have: round(pace.have), need: pace.need, op: target.op, unit: fact.unit, verdict: pace.verdict, label, tone, span: fact.span ?? null,
    text: `${label}: ${number}${reading ? ` in ${reading.week.split("-")[0]}` : ""}.`,
  };
}

/** Entries read for one goal's number; more than a year of days with corrections. */
const ENTRIES = 1000;

/** Each goal's number against its target, by goal id (every goal, or `only` these). A goal without one is left out. */
export async function targetStandings(
  data: McpData, principal: McpPrincipal, tree: GoalTreeView, snapshots: SnapshotView[], now: Date, only?: ReadonlySet<string>,
): Promise<Map<string, TargetStanding>> {
  const goals = [...tree.l1s, ...tree.assigned].flatMap((l1) => l1.l2s ?? []).filter((g) => !only || only.has(g.id));
  const found = await Promise.all(
    goals.map(async (g) => {
      const spec = await data.goalSpec(principal, g.id);
      if (!numericTarget(spec)) return [];
      const saved = savedReadings(g.id, readingSource(spec, specVariant(spec)), snapshots);
      const entries = saved ? [] : await data.goalInputs(principal, g.id, ENTRIES);
      const standing = targetStanding({ spec, entries, saved, dueDate: g.dueDate || null, now: now.getTime() });
      return standing ? [[g.id, standing] as const] : [];
    }),
  );
  return new Map(found.flat());
}
