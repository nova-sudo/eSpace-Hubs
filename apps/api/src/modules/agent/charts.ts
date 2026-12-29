/**
 * Every chart the agent shows. The model names goals and a measure; the
 * numbers, the target and the gaps come from the person's own entries and
 * saved weeks. Pure.
 */

import { isScorecard, specCadence, weekKeyUtc } from "@espace-devhub/shared/goal-specs";
import type { GoalFile, RawEntry, SnapshotView } from "../mcp/data.js";
import { DURATIONS, counterWindow, isLimit, logged, numericTarget, withUnit, type Fact } from "../mcp/standing.js";
import { loggedSeries, monthName, monthOf, monthsBetween, readingWindows } from "../mcp/submissions.js";
import { weekStart, type SavedReadings } from "../mcp/timeline.js";

const DAY = 86_400_000;
/** More than this can't be read as a chart; the newest stay. */
const MAX_POINTS = 60;

/** How the points can be drawn. The agent picks one; the points are the same in all of them. */
export const CHART_FORMS = ["line", "area", "columns", "rows"] as const;
export type ChartForm = (typeof CHART_FORMS)[number];

export interface ChartBlock {
  type: "chart";
  /** Without one it is drawn as columns. */
  form?: ChartForm;
  /** What the numbers count. */
  title: string;
  /** Oldest first. Null: nothing was saved then, which isn't a zero. */
  points: Array<{ label: string; value: number | null }>;
  /** Where it stands: "4 sessions", and when. */
  current: { text: string; at: string };
  /** The line to draw, by name. */
  target: { value: number; text: string } | null;
  /** Something the person needs to read it right. */
  note?: string;
}

type Spec = Record<string, unknown>;
type Points = ChartBlock["points"];

/** Delivery numbers every saved week has, whatever the goals are. */
export const DELIVERY = {
  merged_prs: { key: "merged", title: "Merged pull requests", unit: "merged PRs" },
  reviews: { key: "reviews", title: "Reviews given", unit: "reviews" },
  turnaround: { key: "turnaround", title: "Review turnaround, in hours", unit: "hours" },
  linkage: { key: "linkage", title: "Pull requests linked to a ticket", unit: "%" },
  review_rounds: { key: "rounds", title: "Comments a pull request", unit: "comments a PR" },
} as const;
export type DeliveryMeasure = keyof typeof DELIVERY;

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const shortWeek = (week: string) => week.split("-")[0]!;

/** Saved weeks with the missing ones between them left empty. */
function weekPoints(weeks: Array<{ week: string; value: number | null }>): Points {
  const byWeek = new Map(weeks.map((w) => [w.week, w.value]));
  const starts = weeks.map((w) => weekStart(w.week)).filter((n): n is number => n !== null).sort((a, b) => a - b);
  const points: Points = [];
  // The week that holds 1 January has two keys: the old year's last and the new year's first.
  for (let at = starts[0] ?? 0; starts.length > 0 && at <= starts.at(-1)!; at += 7 * DAY) {
    const keys = [weekKeyUtc(at), weekKeyUtc(at + 6 * DAY)];
    points.push({ label: shortWeek(keys[0]!), value: keys.map((k) => byWeek.get(k)).find((v) => v != null) ?? null });
  }
  return points;
}

function chart(title: string, all: Points, unit: string, target: ChartBlock["target"], extra: Partial<ChartBlock> = {}): ChartBlock | null {
  const points = all.slice(-MAX_POINTS);
  const known = points.filter((p) => p.value !== null);
  if (known.length < 2) return null;
  const last = known.at(-1)!;
  return { type: "chart", title, points, current: { text: withUnit(last.value!, unit), at: last.label }, target, ...extra };
}

const targetLine = (t: { op: string; value: number }, unit: string): NonNullable<ChartBlock["target"]> => ({
  value: t.value, text: `${isLimit(t.op) ? "Limit" : "Target"} ${withUnit(t.value, unit)}`,
});

const ONE = "Only one period has anything to draw. Say the number in words instead.";

export function deliveryChart(measure: DeliveryMeasure, snapshots: readonly SnapshotView[]): ChartBlock | string {
  const { key, title, unit } = DELIVERY[measure];
  // A partial week was frozen without the delivery numbers: its zeros mean "not measured".
  const weeks = snapshots.map((s) => ({ week: s.week, value: s.partial || !Number.isFinite(s.metrics[key]) ? null : s.metrics[key] }));
  if (!weeks.some((w) => w.value !== null)) return "No saved week has that number yet. Snapshots are saved weekly.";
  return chart(title, weekPoints(weeks), unit, null) ?? ONE;
}

const PER: Record<string, string> = { weekly: "a week", monthly: "a month", quarterly: "a quarter", biweekly: "every two weeks" };

interface Bucket { label: string; from: number; to: number }

/** The tracker's own periods that have begun, else the months since the first entry. */
function buckets(spec: Spec, entries: RawEntry[], now: number, since: number | null): { list: Bucket[]; per: string } {
  const cadence = since === null ? (specCadence(spec) as string | null) : null;
  const windows = readingWindows(spec, cadence, entries, now);
  if (windows) {
    const list = windows
      .filter((w) => w.from <= now && (w.state !== "before" || entries.some((e) => e.ts >= w.from && e.ts < w.to)))
      .map(({ label, from, to }) => ({ label, from, to }));
    return { list, per: PER[cadence ?? ""] ?? "each period" };
  }
  const first = new Date(since ?? Math.min(...entries.map((e) => e.ts))).toISOString();
  const months = monthsBetween(monthOf(first), monthOf(new Date(now).toISOString()));
  const start = (m: string) => Date.parse(`${m}-01T00:00:00Z`);
  return {
    list: months.map((m) => {
      const d = new Date(start(m));
      return { label: monthName(m), from: start(m), to: Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) };
    }),
    per: "a month",
  };
}

/** What the number counts, as a chart's title. */
function counted(spec: Spec, fact: Fact): string {
  switch (spec.widget) {
    case "SCALE": return "Rating, 1 to 5";
    case "DATE_LOG": return fact.unit ? capital(fact.unit) : "Dates logged";
    case "INCIDENT_LOG": return DURATIONS.test(fact.unit) ? `${capital(fact.unit)} down` : capital(fact.unit);
    case "BEFORE_AFTER": return fact.unit ? capital(fact.unit) : "Latest value";
    default: return capital(fact.unit || "total");
  }
}

/**
 * `progress` is the number as it is judged: added up when the target is for
 * the whole stretch, by period when it is for one. `per_period` is what was
 * logged each time. Returns a sentence for the agent when there is no chart.
 */
export function goalChart({ spec, entries, files = [], saved, now, measure }: {
  spec: Spec | null;
  entries: RawEntry[];
  files?: GoalFile[];
  saved: SavedReadings | null;
  now: number;
  measure: "progress" | "per_period";
}): ChartBlock | string {
  if (!spec) return "That goal has no tracker yet, so there is nothing to draw.";
  if (isScorecard(spec)) return "That goal is a scorecard: its parts count different things, so there is no one chart. get_goal has each part's entries.";
  const target = numericTarget(spec);
  if (saved) {
    if (saved.note) return saved.note;
    const [any] = saved.weeks;
    if (!any) return "No saved week has a number for that goal yet. Snapshots are saved weekly.";
    const unit = any.text.slice(String(any.value).length).trim();
    // A saved lead time doesn't say whether it is minutes or hours.
    const line = target && spec.widget !== "LEAD_TIME" ? targetLine(target, unit) : null;
    return chart(unit === "%" ? "Percent, by week" : `${capital(unit || "value")}, by week`, weekPoints(saved.weeks), unit, line) ?? ONE;
  }
  if (entries.length === 0) return "Nothing is logged for that goal yet, so there is nothing to draw.";

  const fact = logged(spec, entries, null, now);
  if (!fact) {
    const series = loggedSeries(spec, entries, now, files);
    return (series && chart(series.measure, series.points, "", null)) ?? ONE;
  }
  const { unit } = fact;
  const days = spec.widget === "INCIDENT_LOG" && fact.span !== "cycle" ? fact.days : undefined;
  const addsUp = spec.widget === "DATE_LOG" || spec.widget === "INCIDENT_LOG" || (spec.widget === "COUNTER" && !counterWindow(spec, now));
  const running = measure === "progress" && addsUp;
  const since = running && days ? now - days * DAY : null;
  const { list, per } = buckets(spec, entries, now, since);
  const inside = (b: Bucket) => entries.filter((e) => e.ts >= Math.max(b.from, since ?? -Infinity) && e.ts < b.to);
  // One period's incidents are all of them; the target's own stretch is already in `since`.
  const each = spec.widget === "INCIDENT_LOG" ? { ...spec, manual: { unit } } : spec;
  let sum = 0;
  let begun = false;
  const points = list.map((b) => {
    const own = inside(b);
    const value = own.length > 0 ? (logged(each, own, null, Math.min(b.to - 1, now))?.have ?? null) : null;
    if (!running) return { label: b.label, value };
    if (value !== null) begun = true;
    sum += value ?? 0;
    return { label: b.label, value: begun ? Math.round(sum * 100) / 100 : null };
  });
  const title = counted(spec, fact);
  const reads = spec.widget === "SCALE" || spec.widget === "BEFORE_AFTER";
  const line = target && (running || !addsUp) ? targetLine(target, unit) : null;
  // A target for the whole stretch is no line across single periods.
  const note = target && !line ? `${targetLine(target, unit).text} is for ${fact.span === "cycle" ? "the whole cycle" : `the ${fact.span}`}, not for one period.` : undefined;
  return chart(reads ? title : running ? `${title}, added up${days ? ` over the last ${days} days` : ""}` : `${title} ${per}`, points, unit, line, note ? { note } : {}) ?? ONE;
}

const FORM_WORDS: Record<ChartForm, string> = { line: "a line", area: "a filled line", columns: "columns", rows: "horizontal bars" };

/** The chart in words, for the agent. */
export function chartWords(c: ChartBlock): string {
  return `${c.title}, drawn as ${FORM_WORDS[c.form ?? "columns"]}, oldest first: ${c.points.map((p) => `${p.label}: ${p.value ?? "nothing saved"}`).join(", ")}. Latest: ${c.current.text} in ${c.current.at}. ` +
    `${c.target ? `The line on it: ${c.target.text}.` : "It has no target line."}${c.note ? ` ${c.note}` : ""}`;
}
