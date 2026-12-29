/**
 * Charts the agent puts together itself: which data, over what time, grouped
 * and split how. It names them; every number is counted here from the
 * person's entries, saved weeks and real work (work-data.ts). Pure.
 *
 * Numbers that don't count the same thing never share an axis: each unit gets
 * a panel of its own over the same periods.
 */

import { isScorecard, weekKeyUtc, sundayOnOrBeforeUtc } from "@espace-devhub/shared/goal-specs";
import { z } from "zod";
import type { RawEntry, SnapshotView } from "../mcp/data.js";
import { isLimit, logged, manualUnit, numericTarget, withUnit } from "../mcp/standing.js";
import { weekStart, type SavedReadings } from "../mcp/timeline.js";
import { CHART_FORMS, DELIVERY, type DeliveryMeasure } from "./charts.js";
import { WORK_KINDS, type WorkData, type WorkFact, type WorkKind } from "./work-data.js";

const DAY = 86_400_000;
/** Series in one panel that can still be told apart. The rest are counted together. */
const MAX_SPLIT = 4;
const MAX_GROUPS = 12;
const MAX_BUCKETS = 60;
const MAX_ITEMS = 200;

const SAVED = ["reviews", "turnaround", "linkage", "review_rounds"] as const satisfies readonly DeliveryMeasure[];
const TIMES = ["day", "week", "month", "quarter"] as const;
const FIELDS = ["repo", "label", "type", "status"] as const;
const RANGES = ["last_30_days", "last_90_days", "last_12_months", "this_quarter", "this_year", "last_year"] as const;
type Time = (typeof TIMES)[number];
type Field = (typeof FIELDS)[number];
const isTime = (by: string): by is Time => (TIMES as readonly string[]).includes(by);
const isWork = (of: string): of is WorkKind => (WORK_KINDS as readonly string[]).includes(of);

const word = z.string().trim().min(1).max(120);
const isDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((d) => !Number.isNaN(Date.parse(d)), "Not a day.");

const seriesSchema = z.object({
  of: z.enum(["goal", ...WORK_KINDS, ...SAVED]).describe("goal: what was logged or measured for one goal (needs goal_id). pull_requests: their merged ones. tickets: theirs in Jira. builds: CI runs. The others are the weekly saved delivery numbers."),
  goal_id: z.string().min(1).max(200).optional(),
  show: z.enum(["count", "average_hours", "pass_rate"]).optional().describe("Default count. average_hours: opened to merged or finished, or how long a build ran. pass_rate: builds only."),
  where: z.object({ repo: word.optional(), label: word.optional(), type: word.optional(), status: word.optional(), text: word.optional() }).optional()
    .describe("Only these. repo is owner/name, or the project of a ticket; type is a ticket's type or a build's branch; text is in the title."),
  name: z.string().trim().min(1).max(60).optional(),
});

export const exploreShape = {
  series: z.array(seriesSchema).min(1).max(4),
  by: z.enum([...TIMES, ...FIELDS]).optional().describe("What the axis is: time, or one bar per repo, label, type or status. Default month, or week for a short range."),
  split: z.enum(FIELDS).optional().describe("Splits a single pull_requests, tickets or builds series into one per repo, label, type or status."),
  range: z.enum(RANGES).optional().describe("Default this_year. Prefer it to dates: a saved view keeps up with it."),
  from: isDay.optional(),
  to: isDay.optional(),
  compare: z.literal("year_before").optional().describe("One series over time, beside the same time a year earlier."),
  add_up: z.boolean().optional().describe("Each period on top of the ones before it, for a total that grows."),
  form: z.enum([...CHART_FORMS, "stacked"]).optional().describe("line, area, columns, rows (horizontal bars), or stacked columns for the parts of a count."),
};

export const exploreSchema = z.object(exploreShape);
export type ExploreAsk = z.infer<typeof exploreSchema>;
type Ask = ExploreAsk["series"][number];

export interface ExploreBlock {
  type: "explore";
  form: NonNullable<ExploreAsk["form"]>;
  labels: string[];
  panels: Array<{
    unit: string;
    series: Array<{ name: string; values: Array<number | null>; other?: boolean; target?: { value: number; text: string } }>;
  }>;
  /** What is behind the numbers: `x` is the label's place, `s` the series', counted across the panels. */
  items: Array<{ x: number; s: number; when: string; title: string; sub: string; url: string | null }>;
  /** How many more there are than `items` holds. */
  more: number;
  notes: string[];
  /** What to choose from in the filters above it. */
  choices: { repo: string[]; label: string[]; type: string[]; status: string[] };
  ask: ExploreAsk;
}

export interface ExploreGoal { title: string; spec: Record<string, unknown> | null; entries: RawEntry[]; saved: SavedReadings | null }
export interface ExploreData {
  goals: ReadonlyMap<string, ExploreGoal>;
  work: Partial<Record<WorkKind, WorkData>>;
  snapshots: readonly SnapshotView[];
}

// ─── time ────────────────────────────────────────────────────────────

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
interface Span { from: number; to: number }
interface Bucket extends Span { label: string }

const startOfDay = (ms: number) => Math.floor(ms / DAY) * DAY;
const dated = (ms: number) => `${new Date(ms).getUTCDate()} ${MONTHS[new Date(ms).getUTCMonth()]} ${new Date(ms).getUTCFullYear()}`;

/** The stretch asked for; `to` is just past its last day and never later than now. */
export function spanOf(ask: Pick<ExploreAsk, "range" | "from" | "to">, now: number): Span {
  const d = new Date(now);
  const [y, m] = [d.getUTCFullYear(), d.getUTCMonth()];
  const end = startOfDay(now) + DAY;
  const named: Record<(typeof RANGES)[number], Span> = {
    last_30_days: { from: end - 30 * DAY, to: end },
    last_90_days: { from: end - 90 * DAY, to: end },
    last_12_months: { from: Date.UTC(y, m - 11, 1), to: end },
    this_quarter: { from: Date.UTC(y, Math.floor(m / 3) * 3, 1), to: end },
    this_year: { from: Date.UTC(y, 0, 1), to: end },
    last_year: { from: Date.UTC(y - 1, 0, 1), to: Date.UTC(y, 0, 1) },
  };
  const base = named[ask.range ?? "this_year"];
  const to = Math.min(ask.to ? Date.parse(ask.to) + DAY : base.to, end);
  return { from: ask.from ? Date.parse(ask.from) : base.from, to };
}

const yearBefore = (ms: number) => {
  const d = new Date(ms);
  return Date.UTC(d.getUTCFullYear() - 1, d.getUTCMonth(), d.getUTCDate());
};

const START: Record<Time, (ms: number) => number> = {
  day: startOfDay,
  week: (ms) => sundayOnOrBeforeUtc(ms),
  month: (ms) => Date.UTC(new Date(ms).getUTCFullYear(), new Date(ms).getUTCMonth(), 1),
  quarter: (ms) => Date.UTC(new Date(ms).getUTCFullYear(), Math.floor(new Date(ms).getUTCMonth() / 3) * 3, 1),
};
const NEXT: Record<Time, (ms: number) => number> = {
  day: (ms) => ms + DAY,
  week: (ms) => ms + 7 * DAY,
  month: (ms) => Date.UTC(new Date(ms).getUTCFullYear(), new Date(ms).getUTCMonth() + 1, 1),
  quarter: (ms) => Date.UTC(new Date(ms).getUTCFullYear(), new Date(ms).getUTCMonth() + 3, 1),
};

export function bucketsOf(span: Span, by: Time): Bucket[] {
  const many = new Date(span.from).getUTCFullYear() !== new Date(span.to - 1).getUTCFullYear();
  const out: Bucket[] = [];
  for (let at = START[by](span.from); at < span.to; at = NEXT[by](at)) {
    const d = new Date(at);
    const year = many ? ` ${String(d.getUTCFullYear()).slice(2)}` : "";
    const label =
      by === "day" ? `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`
      // The week that holds 1 January is named after the year it is in.
      : by === "week" ? weekKeyUtc(Math.max(at, span.from)).split("-")[0]! + year
      : by === "month" ? MONTHS[d.getUTCMonth()]! + year
      : `Q${Math.floor(d.getUTCMonth() / 3) + 1}${year}`;
    out.push({ label, from: Math.max(at, span.from), to: Math.min(NEXT[by](at), span.to) });
  }
  return out;
}

// ─── counting ────────────────────────────────────────────────────────

const UNIT: Record<WorkKind, string> = { pull_requests: "merged pull requests", tickets: "tickets finished", builds: "builds" };
const HOURS: Record<WorkKind, string> = { pull_requests: "hours from opened to merged", tickets: "hours from opened to finished", builds: "hours a build ran" };
const NAME: Record<WorkKind, string> = { pull_requests: "Merged pull requests", tickets: "Tickets finished", builds: "Builds" };
const round = (n: number) => Math.round(n * 10) / 10;

const valuesOf = (f: WorkFact, field: Field): string[] =>
  field === "label" ? (f.labels.length ? f.labels : ["no label"]) : [(field === "repo" ? f.repo : f[field]) ?? "none"];

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

function chosen(facts: WorkFact[], where: Ask["where"]): WorkFact[] {
  if (!where) return facts;
  return facts.filter((f) =>
    FIELDS.every((k) => where[k] === undefined || valuesOf(f, k).some((v) => same(v, where[k]!) || (k === "repo" && v.toLowerCase().endsWith(`/${where[k]!.toLowerCase()}`)))) &&
    (where.text === undefined || f.title.toLowerCase().includes(where.text.toLowerCase())));
}

function measure(facts: WorkFact[], show: Ask["show"]): number | null {
  if (show === "average_hours") {
    const hours = facts.flatMap((f) => (f.hours === null ? [] : [f.hours]));
    return hours.length ? round(hours.reduce((a, b) => a + b, 0) / hours.length) : null;
  }
  if (show === "pass_rate") {
    const [passed, failed] = ["passed", "failed"].map((s) => facts.filter((f) => f.status === s).length) as [number, number];
    return passed + failed ? round((passed / (passed + failed)) * 100) : null;
  }
  return facts.length;
}

type Item = Omit<ExploreBlock["items"][number], "x" | "s"> & { at: number };
/** One line or set of bars before it has its place. `inside` is what each number is made of. */
interface Drawn { name: string; unit: string; values: Array<number | null>; inside: Item[][]; other?: boolean; target?: { value: number; text: string } }

const itemOf = (f: WorkFact): Item => ({
  at: f.at ?? Infinity, when: f.at === null ? "Not finished" : dated(f.at), title: `${f.ref} ${f.title}`.trim(),
  sub: [f.repo, f.type, f.status === "merged" ? null : f.status, f.hours === null ? null : `${f.hours} h`].filter(Boolean).join(", "), url: f.url,
});

const unitOf = (of: WorkKind, show: Ask["show"]) => (show === "pass_rate" ? "%" : show === "average_hours" ? HOURS[of] : UNIT[of]);
const nameOf = (s: Ask) => {
  const only = Object.values(s.where ?? {}).filter(Boolean).join(", ");
  const base = s.show === "pass_rate" ? "Build pass rate" : NAME[s.of as WorkKind];
  return s.name ?? (only ? `${base}: ${only}` : base);
};

function overTime(s: Ask, facts: WorkFact[], buckets: Bucket[], since: number, name: string): Drawn {
  const inside = buckets.map((b) => facts.filter((f) => f.at !== null && f.at >= b.from && f.at < b.to));
  return {
    name, unit: unitOf(s.of as WorkKind, s.show),
    // A period that was only read in part isn't a low number.
    values: inside.map((list, i) => (buckets[i]!.from < since ? null : measure(list, s.show))),
    inside: inside.map((list) => list.map(itemOf)),
  };
}

const ADDS = new Set(["COUNTER", "DATE_LOG", "INCIDENT_LOG"]);

const entryText = (value: unknown, unit: string): string => {
  if (typeof value === "number") return withUnit(value, unit);
  if (value && typeof value === "object") {
    const v = value as Record<string, unknown>;
    if (typeof v.severity === "string") return `${v.severity}${v.downtime ? `, ${String(v.downtime)} ${unit || "minutes"}` : ""}`;
    if (v.current !== undefined) return withUnit(Number(v.current), unit);
  }
  return "Logged";
};

function goalSeries(s: Ask, g: ExploreGoal, buckets: Bucket[], addUp: boolean, now: number): Drawn | string {
  const { spec, saved, title } = g;
  if (!spec) return `${title} has no tracker yet.`;
  if (isScorecard(spec)) return `${title} is a scorecard: its parts count different things.`;
  const target = numericTarget(spec);
  const name = s.name ?? title;
  const line = (unit: string) => (target && spec.widget !== "LEAD_TIME" ? { target: { value: target.value, text: `${isLimit(target.op) ? "Limit" : "Target"} ${withUnit(target.value, unit)}` } } : {});
  if (saved) {
    if (saved.note) return `${title}: ${saved.note}`;
    const [any] = saved.weeks;
    if (!any) return `${title}: no saved week has a number yet.`;
    const unit = any.text.slice(String(any.value).length).trim();
    const inside = buckets.map((b) => saved.weeks.filter((w) => {
      const at = weekStart(w.week)!;
      // By its middle, so a week belongs to the month most of it is in.
      return at + 3 * DAY >= b.from && at + 3 * DAY < b.to;
    }));
    return {
      name, unit: unit || "value", values: inside.map((ws) => ws.at(-1)?.value ?? null),
      inside: inside.map((ws) => ws.map((w) => ({ at: weekStart(w.week)!, when: w.week.split("-")[0]!, title: w.text, sub: "Saved week", url: null }))), ...line(unit),
    };
  }
  const adds = ADDS.has(String(spec.widget));
  const unit = manualUnit(spec);
  // One period's own entries, without the tracker's own window over them.
  const plain = { ...spec, manual: { unit } };
  const inside = buckets.map((b) => g.entries.filter((e) => e.ts >= b.from && e.ts < b.to));
  const values = inside.map((own, i) => {
    const have = own.length ? logged(plain, own, null, Math.min(buckets[i]!.to - 1, now))?.have : undefined;
    return have === undefined || !Number.isFinite(have) ? null : round(have);
  });
  const known = values.some((v) => v !== null);
  if (g.entries.length > 0 && inside.some((l) => l.length) && !known) {
    return { name, unit: "entries", values: inside.map((l) => l.length || null), inside: inside.map((l) => l.map((e) => entryItem(e, unit))) };
  }
  const whole = !(spec.manual as { cadence?: unknown } | undefined)?.cadence || spec.widget === "DATE_LOG";
  return {
    name, unit: spec.widget === "SCALE" ? "rating, 1 to 5" : unit || (spec.widget === "INCIDENT_LOG" ? "minutes" : "logged"),
    values, inside: inside.map((l) => l.map((e) => entryItem(e, unit))),
    ...(!adds || (addUp && whole) ? line(unit) : {}),
  };
}

const entryItem = (e: RawEntry, unit: string): Item => ({ at: e.ts, when: dated(e.ts), title: entryText(e.value, unit), sub: e.note ?? "", url: null });

function savedSeries(s: Ask, snapshots: readonly SnapshotView[], buckets: Bucket[]): Drawn {
  const { key, title, unit } = DELIVERY[s.of as DeliveryMeasure];
  const inside = buckets.map((b) => snapshots.flatMap((x) => {
    const at = weekStart(x.week);
    const value = x.metrics[key];
    return at !== null && !x.partial && Number.isFinite(value) && at + 3 * DAY >= b.from && at + 3 * DAY < b.to ? [{ at, value, week: x.week.split("-")[0]! }] : [];
  }).sort((a, b_) => a.at - b_.at));
  return {
    name: s.name ?? title, unit, values: inside.map((l) => (l.length ? l.at(-1)!.value : null)),
    inside: inside.map((l) => l.map((w) => ({ at: w.at, when: w.week, title: withUnit(w.value, unit), sub: "Saved week", url: null }))),
  };
}

const byUse = (values: string[]) => {
  const n = new Map<string, number>();
  for (const v of values) n.set(v, (n.get(v) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([v]) => v);
};

function added(d: Drawn): Drawn {
  let sum = 0;
  let begun = false;
  return { ...d, values: d.values.map((v) => {
    if (v !== null) begun = true;
    sum += v ?? 0;
    return begun ? round(sum) : null;
  }) };
}

// ─── the chart ───────────────────────────────────────────────────────

/** What is wrong with the question itself, or null. */
export function exploreProblem(ask: ExploreAsk): string | null {
  const work = ask.series.filter((s) => isWork(s.of));
  for (const s of ask.series) {
    if (s.of === "goal" && !s.goal_id) return "A goal series needs its goal_id.";
    if (s.show === "pass_rate" && s.of !== "builds") return "pass_rate is only for builds.";
    if (s.show && !isWork(s.of)) return `show doesn't fit ${s.of}.`;
    if (s.where && !isWork(s.of)) return `where doesn't fit ${s.of}: only pull_requests, tickets and builds can be filtered.`;
  }
  if (ask.by && !isTime(ask.by) && work.length !== ask.series.length) return `Only pull_requests, tickets and builds can be shown by ${ask.by}. Show the others over time.`;
  if (ask.split && (ask.series.length !== 1 || work.length !== 1)) return "split needs exactly one pull_requests, tickets or builds series.";
  if (ask.split && ask.split === ask.by) return "split and by are the same.";
  if (ask.compare && (ask.series.length !== 1 || ask.split || (ask.by && !isTime(ask.by)))) return "compare needs exactly one series over time, without a split.";
  if (ask.from && ask.to && ask.from > ask.to) return "from is after to.";
  return null;
}

/** The day everything has to be read from. */
export const readFrom = (ask: ExploreAsk, now: number) => {
  const { from } = spanOf(ask, now);
  return ask.compare ? yearBefore(from) : from;
};

export function explore(ask: ExploreAsk, data: ExploreData, now: number): { block: ExploreBlock; words: string } | string {
  const problem = exploreProblem(ask);
  if (problem) return problem;
  const span = spanOf(ask, now);
  if (span.to <= span.from) return "That time hasn't begun yet.";
  const notes: string[] = [];
  const missing: string[] = [];
  const days = (span.to - span.from) / DAY;
  let by = ask.by ?? (days > 120 ? "month" : "week");
  if (by === "day" && days > MAX_BUCKETS) {
    by = "week";
    notes.push("Shown by week: there are too many days.");
  }
  const facts = (s: Ask, of: WorkKind) => chosen(data.work[of]?.facts ?? [], s.where);
  const shown = ask.series.filter((s) => {
    const work = isWork(s.of) ? data.work[s.of] : undefined;
    if (work?.problem) missing.push(work.problem);
    else if (work) notes.push(...work.notes);
    return !work?.problem;
  });
  if (shown.length === 0) return [...new Set(missing)].join(" ");

  let labels: string[];
  let drawn: Drawn[] = [];
  const parts = (s: Ask, all: WorkFact[]): Array<{ name: string; facts: WorkFact[]; other?: boolean }> => {
    if (!ask.split) return [{ name: nameOf(s), facts: all }];
    const values = byUse(all.flatMap((f) => valuesOf(f, ask.split!)));
    const top = values.slice(0, MAX_SPLIT);
    const out = top.map((v) => ({ name: v, facts: all.filter((f) => valuesOf(f, ask.split!).includes(v)) }));
    const rest = all.filter((f) => !valuesOf(f, ask.split!).some((v) => top.includes(v)));
    return rest.length ? [...out, { name: "Other", facts: rest, other: true }] : out;
  };

  if (isTime(by)) {
    const buckets = bucketsOf(span, by).slice(-MAX_BUCKETS);
    labels = buckets.map((b) => b.label);
    const draw = (s: Ask, bs: Bucket[]): Drawn[] => {
      if (isWork(s.of)) {
        const { since } = data.work[s.of]!;
        const dates = facts(s, s.of).filter((f) => f.at !== null && f.at >= bs[0]!.from && f.at < bs.at(-1)!.to);
        return parts(s, dates).map((p) => ({ ...overTime(s, p.facts, bs, startOfDay(since), p.name), ...(p.other ? { other: true } : {}) }));
      }
      if (s.of !== "goal") return [savedSeries(s, data.snapshots, bs)];
      const goal = data.goals.get(s.goal_id!);
      const one = goal ? goalSeries(s, goal, bs, ask.add_up === true, now) : `The user has no goal with the id "${s.goal_id}". Look it up with list_goals.`;
      if (typeof one !== "string") return [one];
      missing.push(one);
      return [];
    };
    drawn = shown.flatMap((s) => draw(s, buckets));
    if (ask.compare && drawn.length) {
      const before = buckets.map((b) => ({ label: b.label, from: yearBefore(b.from), to: yearBefore(b.to) }));
      const year = (ms: number) => String(new Date(ms).getUTCFullYear());
      const old = draw(shown[0]!, before);
      const oneYear = year(span.from) === year(span.to - 1);
      drawn = [{ ...drawn[0]!, name: oneYear ? year(span.from) : "This time" }, ...old.map((d) => ({ ...d, name: oneYear ? year(yearBefore(span.from)) : "A year before", target: undefined }))];
    }
    if (ask.add_up) drawn = drawn.map((d) => (d.unit === "%" || d.unit.startsWith("hours from") || d.unit.startsWith("rating") ? d : added(d)));
  } else {
    const field = by;
    const inTime = (f: WorkFact) => (f.at === null ? field === "status" || ask.split === "status" : f.at >= span.from && f.at < span.to);
    const all = shown.map((s) => ({ s, facts: facts(s, s.of as WorkKind).filter(inTime) }));
    const values = byUse(all.flatMap(({ facts: fs }) => fs.flatMap((f) => valuesOf(f, field))));
    labels = values.slice(0, MAX_GROUPS);
    if (values.length > labels.length) notes.push(`The ${labels.length} biggest of ${values.length}.`);
    drawn = all.flatMap(({ s, facts: fs }) => parts(s, fs).map((p) => {
      const inside = labels.map((l) => p.facts.filter((f) => valuesOf(f, field).includes(l)));
      return { name: p.name, unit: unitOf(s.of as WorkKind, s.show).replace("tickets finished", field === "status" ? "tickets" : "tickets finished"), values: inside.map((l) => (l.length ? measure(l, s.show) : null)), inside: inside.map((l) => l.map(itemOf)), ...(p.other ? { other: true } : {}) };
    }));
    if (field === "label") notes.push("One with several labels is counted under each.");
  }
  if (ask.split === "label") notes.push("One with several labels is counted under each.");
  if (!drawn.some((d) => d.values.some((v) => v))) {
    return [...new Set(missing), `There is nothing to draw between ${dated(span.from)} and ${dated(span.to - 1)}${ask.series.some((s) => s.where) ? " with that filter" : ""}.`].join(" ");
  }
  notes.push(...missing.map((m) => `Not shown: ${m}`));

  const panels: ExploreBlock["panels"] = [];
  const order: Drawn[] = [];
  for (const unit of [...new Set(drawn.map((d) => d.unit))]) {
    const own = drawn.filter((d) => d.unit === unit);
    order.push(...own);
    panels.push({ unit, series: own.map(({ name, values, other, target }) => ({ name, values, ...(other ? { other } : {}), ...(target ? { target } : {}) })) });
  }
  const everything = order.flatMap((d, s) => d.inside.flatMap((list, x) => list.map((it) => ({ x, s, ...it })))).sort((a, b) => b.at - a.at);
  const seen = ask.series.flatMap((s) => (isWork(s.of) ? (data.work[s.of]?.facts ?? []) : []));
  const choices = Object.fromEntries(FIELDS.map((f) => [f, byUse(seen.flatMap((x) => valuesOf(x, f))).slice(0, 30)])) as ExploreBlock["choices"];
  const split = panels.length === 1 && order.length > 1;
  // Shares and averages can't be stacked, and a line between repos means nothing.
  const counts = panels.every((p) => p.series.length > 1 && !/^(%|hours|rating)/.test(p.unit));
  const fits = ask.form === "stacked" ? counts && !ask.compare : ask.form !== undefined && (isTime(by) || (ask.form !== "line" && ask.form !== "area"));
  const block: ExploreBlock = {
    type: "explore",
    form: fits ? ask.form! : isTime(by) ? (split && ask.split && counts ? "stacked" : labels.length > 14 || order.length > 1 ? "line" : "columns") : "rows",
    labels, panels,
    items: everything.slice(0, MAX_ITEMS).map(({ at: _at, ...it }) => it),
    more: Math.max(0, everything.length - MAX_ITEMS),
    notes: [...new Set(notes)], choices, ask,
  };
  return { block, words: exploreWords(block, span) };
}

/** The same chart in words, for the agent. */
function exploreWords(b: ExploreBlock, span: Span): string {
  const lines = b.panels.flatMap((p) => p.series.map((s) =>
    `${s.name} (${p.unit}): ${b.labels.map((l, i) => `${l}: ${s.values[i] ?? "nothing"}`).join(", ")}.${s.target ? ` ${s.target.text}.` : ""}`));
  return [`Drawn as ${b.form}, ${dated(span.from)} to ${dated(span.to - 1)}. The user can press a bar or point to see what is behind it, and change the time, grouping and filter there.`, ...lines, ...b.notes].join("\n");
}

/** Rows for the agent to read, when it needs to know why a number moved. Titles are other people's text. */
export function workWords(kind: WorkKind, data: WorkData, where: Ask["where"], span: Span, max = 60): string {
  if (data.problem) return data.problem;
  const rows = chosen(data.facts, where).filter((f) => f.at === null || (f.at >= span.from && f.at < span.to));
  if (rows.length === 0) return `No ${kind.replace("_", " ")} like that between ${dated(span.from)} and ${dated(span.to - 1)}.${data.notes.length ? ` ${data.notes.join(" ")}` : ""}`;
  const line = (f: WorkFact) => JSON.stringify({ when: f.at === null ? "open" : new Date(f.at).toISOString().slice(0, 10), ref: f.ref, title: f.title.slice(0, 160), repo: f.repo, status: f.status, ...(f.type ? { type: f.type } : {}), ...(f.labels.length ? { labels: f.labels.slice(0, 6) } : {}), ...(f.hours === null ? {} : { hours: f.hours }) });
  const total = (field: Field) => byUse(rows.flatMap((f) => valuesOf(f, field))).slice(0, 8).map((v) => `${v} ${rows.filter((f) => valuesOf(f, field).includes(v)).length}`).join(", ");
  return [
    `${rows.length} ${kind.replace("_", " ")}, newest first${rows.length > max ? `; the first ${max} are listed` : ""}. By repo: ${total("repo")}. By status: ${total("status")}.`,
    ...data.notes, ...rows.slice(0, max).map(line),
  ].join("\n");
}
