/**
 * The maths behind the Snapshots page: which two weeks are compared, what
 * each side holds, and what changed. Pure, no React and no stores.
 *
 * Two rules run through all of it:
 *   - "unknown" is never zero. A week saved without provider data stores 0
 *     for its PR numbers; here that is null, and a null can't be compared.
 *   - a colour needs a direction. "Better" comes from the goal's own ladder
 *     or target, then from what the tracker measures. Without one the change
 *     is shown in neutral.
 */

import { SPEC_KINDS, SPEC_KIND_META, SPEC_VARIANTS } from "@espace-devhub/shared/goal-specs";
import { parseWeekLabel, weekRangeFromLabel } from "@/lib/date";
import { plural } from "@/lib/fmt";

const DAY = 24 * 60 * 60 * 1000;
const round1 = (n) => Math.round(n * 10) / 10;

/* ─────────────── weeks ─────────────── */

/** "W42-2026" → "Week 42", or "Week 42, 2026" when the year has to be said. */
export function weekName(label, withYear = false) {
  const p = parseWeekLabel(label);
  if (!p) return label || "";
  return withYear ? `Week ${p.week}, ${p.year}` : `Week ${p.week}`;
}

/** Whole weeks from `a` to `b` (0 when either can't be read). */
export function weeksBetween(a, b) {
  const from = weekRangeFromLabel(a);
  const to = weekRangeFromLabel(b);
  if (!from || !to) return 0;
  return Math.round((to.start - from.start) / (7 * DAY));
}

/**
 * The two weeks to compare, older first. `picked` is what the person chose
 * (`{ from, to }`, either may be null or gone); the default is the week at
 * `start` (the latest) against the one before it. Snapshots are newest first,
 * as the store keeps them.
 */
export function resolvePair(snapshots, picked = {}, start = 0) {
  const list = Array.isArray(snapshots) ? snapshots : [];
  const at = (week) => (week ? list.findIndex((s) => s.week === week) : -1);
  if (list.length < 2) return { older: null, newer: list[0] ?? null, from: null, to: list[0]?.week ?? null, same: false };
  let to = at(picked.to);
  let from = at(picked.from);
  if (to < 0 && from < 0) to = Math.min(start, list.length - 2);
  if (to < 0) to = from === 0 ? 1 : 0;
  if (from < 0) from = to + 1 < list.length ? to + 1 : to - 1;
  return {
    newer: list[Math.min(from, to)],
    older: list[Math.max(from, to)],
    from: list[from].week,
    to: list[to].week,
    same: from === to,
  };
}

/**
 * Where the default pair starts: the latest two neighbours that share
 * something to compare. A week saved a moment ago often holds nothing the
 * week before it does, and a page of "Cannot compare" helps nobody.
 * `strength(older, newer)` says how much a pair shares: 2 goals, 1 only
 * headline numbers, 0 nothing.
 */
export function latestComparable(snapshots, strength) {
  const list = Array.isArray(snapshots) ? snapshots : [];
  let numbersOnly = -1;
  for (let i = 0; i + 1 < list.length; i += 1) {
    const s = strength(list[i + 1], list[i]);
    if (s === 2) return i;
    if (s === 1 && numbersOnly < 0) numbersOnly = i;
  }
  return Math.max(0, numbersOnly);
}

/**
 * One-tap comparisons that exist in this history, always ending at the
 * latest week. One that would repeat an earlier one is left out.
 */
export function comparisonPresets(snapshots) {
  const list = Array.isArray(snapshots) ? snapshots : [];
  if (list.length < 2) return [];
  const latest = list[0].week;
  // The nearest saved week at least `weeks` back, unless it is far off the mark.
  const back = (weeks, slack) =>
    list.find((s) => {
      const gap = weeksBetween(s.week, latest);
      return gap >= weeks && gap <= weeks + slack;
    })?.week;
  const year = parseWeekLabel(latest)?.year;
  const start = [...list].reverse().find((s) => parseWeekLabel(s.week)?.year === year)?.week;
  const seen = new Set([latest]);
  return [
    { id: "last", label: weeksBetween(list[1].week, latest) <= 1 ? "Last week" : "Previous snapshot", from: list[1].week },
    { id: "month", label: "A month ago", from: back(4, 2) },
    { id: "quarter", label: "A quarter ago", from: back(13, 3) },
    { id: "cycle", label: "Start of the cycle", from: start },
  ]
    .filter((p) => p.from && !seen.has(p.from) && seen.add(p.from))
    .map((p) => ({ ...p, to: latest }));
}

/** Saved weeks in reading order, grouped by year: `[{ year, snapshots }]`, oldest first. */
export function weeksByYear(snapshots) {
  const years = new Map();
  for (const s of [...(snapshots || [])].reverse()) {
    const year = parseWeekLabel(s.week)?.year ?? null;
    if (!years.has(year)) years.set(year, []);
    years.get(year).push(s);
  }
  return [...years].map(([year, list]) => ({ year, snapshots: list }));
}

/* ─────────────── how a week was saved ─────────────── */

const hasGap = (s, gap) => Boolean(s && Array.isArray(s.gaps) && s.gaps.includes(gap));

const AUTO_HINT =
  "Captured automatically when the work-week ended (dashboard visit or the weekly server job) — not something you clicked.";

/** The week's source: its label, whether numbers are missing, and what that means. */
export function captureKind(s) {
  const auto = s?.capturedBy === "auto";
  const partial = Boolean(s?.partial) || hasGap(s, "provider-metrics");
  const label = auto ? (partial ? "Auto · partial" : "Auto") : partial ? "Partial" : "Manual";
  const missing = hasGap(s, "provider-metrics")
    ? "Captured without your provider data, so PR and review numbers are unknown (shown as —). Manual-tracker readings are real."
    : hasGap(s, "events")
      ? "Captured too late to read your review activity, so reviews given is unknown (shown as —)."
      : partial
        ? "Some of this week's numbers are unknown."
        : null;
  return {
    label,
    auto,
    partial,
    short: missing
      ? hasGap(s, "provider-metrics")
        ? "Saved without provider data. PR numbers are unknown."
        : hasGap(s, "events")
          ? "Review counts are unknown."
          : missing
      : auto
        ? "Saved for you when the week ended."
        : "Captured by you.",
    hint: missing
      ? `${auto ? `${AUTO_HINT} ` : ""}${missing}`
      : auto
        ? AUTO_HINT
        : "Captured by you with Snapshot now.",
  };
}

/* ─────────────── headline metrics ─────────────── */

export const METRICS = [
  { id: "merged", label: "Merged PRs", unit: "", better: "higher", sub: "in the week" },
  { id: "reviews", label: "Reviews given", unit: "", better: "higher", sub: "comments on PRs" },
  { id: "turnaround", label: "Turnaround", unit: "h", better: "lower", sub: "median, open to merge" },
  { id: "linkage", label: "Jira linkage", unit: "%", better: "higher", sub: "PRs with a ticket" },
  { id: "rounds", label: "Rounds per PR", unit: "", better: "lower", sub: "reviewer comments" },
];

/** One headline number, or null when that week never measured it. */
export function metricValue(snapshot, id) {
  if (!snapshot || hasGap(snapshot, "provider-metrics")) return null;
  if (id === "reviews" && hasGap(snapshot, "events")) return null;
  const n = snapshot[id];
  return Number.isFinite(n) ? n : null;
}

/** +1 better, -1 worse, 0 when it didn't move or nothing says which way is better. */
export function changeDirection(delta, better) {
  if (!delta || !better) return 0;
  return (better === "lower" ? delta < 0 : delta > 0) ? 1 : -1;
}

/** `[{ ...metric, older, newer, delta, dir }]`; `delta` is null when a side is unknown. */
export function compareMetrics(older, newer) {
  return METRICS.map((m) => {
    const a = metricValue(older, m.id);
    const b = metricValue(newer, m.id);
    const delta = a == null || b == null ? null : round1(b - a);
    return { ...m, older: a, newer: b, delta, dir: changeDirection(delta, m.better) };
  });
}

/* ─────────────── goal readings ─────────────── */

const K = SPEC_KINDS;
const PERCENT = { unit: "%", scale: 100 };

/** What each tracker's stored number is, and which way is better by nature. */
const KIND = {
  [K.MERGED_COUNT]: { noun: "merged PR", better: "higher", restarts: true },
  [K.REVIEW_ROUNDS]: { noun: "round", better: "lower" },
  [K.TURNAROUND]: { unit: "h", better: "lower" },
  [K.LINKAGE]: { ...PERCENT, better: "higher" },
  [K.TICKET_CYCLE]: { noun: "ticket" },
  [K.FIRST_PASS_RATE]: { ...PERCENT, better: "higher" },
  [K.ASSISTED_SHARE]: { ...PERCENT, better: "higher" },
  [K.LABEL_SHARE]: { ...PERCENT, better: "higher" },
  [K.TICKET_TYPE_SHARE]: { ...PERCENT },
  [K.DEFECT_RATE]: { ...PERCENT, better: "lower" },
  [K.RESTORE_TIME]: { unit: " min", better: "lower" },
  [K.DEPLOY_FREQUENCY]: { noun: "deploy", better: "higher" },
  // Older captures froze a sentence like "2h 5m": the leading number lost its
  // unit. Captures that carry `unit: "min"` hold the median in minutes.
  [K.LEAD_TIME]: { better: "lower", unitLost: true },
  [K.BUILD_PASS_RATE]: { ...PERCENT, better: "higher" },
  [K.CODE_RUBRIC]: { noun: "merged PR" },
  [K.COUNTER]: { better: "higher", restarts: true },
  [K.SCALE]: { suffix: " of 5", scale: 5, better: "higher" },
  [K.MILESTONE]: { ...PERCENT, better: "higher", suffix: "% done" },
  [K.RECURRING_MILESTONE]: { ...PERCENT, better: "higher", suffix: "% done" },
  [K.DATE_LOG]: { nouns: ["entry", "entries"], better: "higher", restarts: true },
  [K.FREE_TEXT]: { nouns: ["entry", "entries"] },
  [K.COMPOSED]: { nouns: ["entry", "entries"] },
  [K.INCIDENT_LOG]: { nouns: ["entry", "entries"] },
  [K.BEFORE_AFTER]: {},
  [K.SCORECARD]: { better: "higher" },
};

const COUNT_MODE = new Set([K.LABEL_SHARE, K.TICKET_TYPE_SHARE]);

/** The kind's number format with the tracker's own unit applied. */
function formatFor(spec) {
  const kind = KIND[spec?.widget] || {};
  if (COUNT_MODE.has(spec?.widget) && spec?.source?.labelMode === "count") {
    return { noun: "PR", better: kind.better };
  }
  const own = spec?.manual?.unit;
  if (own && (spec.widget === K.COUNTER || spec.widget === K.BEFORE_AFTER)) {
    return { ...kind, unit: own === "%" ? "%" : ` ${own}` };
  }
  return kind;
}

/**
 * Which way is better for this goal: its numeric ladder, then its target,
 * then what the tracker measures. "=" targets have no better side.
 * `beforeAfter` answers for a before/after tracker (its direction can hide
 * in the goal's wording).
 */
export function goalDirection(spec, reading, beforeAfter) {
  const ladder = spec?.tierScale?.direction;
  if (ladder === "higher" || ladder === "lower") return ladder;
  const op = reading?.target?.op;
  if (op === ">=") return "higher";
  if (op === "<=") return "lower";
  if (op === "=") return null;
  if (spec?.widget === K.BEFORE_AFTER) return beforeAfter ?? null;
  return KIND[spec?.widget]?.better ?? null;
}

/** "8 merged PRs", "94%", "14h", "4 of 5" — a stored number in the goal's own words. */
export function readingText(value, spec) {
  const f = formatFor(spec);
  const n = round1(value);
  if (f.suffix) return `${n}${f.suffix}`;
  if (f.unit) return `${n}${f.unit}`;
  if (f.nouns) return plural(n, ...f.nouns);
  if (f.noun) return plural(n, f.noun);
  return String(n);
}

function deltaText(delta, spec) {
  const f = formatFor(spec);
  const sign = delta > 0 ? "+" : "−";
  const n = Math.abs(delta);
  if (f.scale) return `${sign}${plural(n, "point")}`;
  if (f.unit) return `${sign}${n}${f.unit}`;
  if (f.nouns) return `${sign}${plural(n, ...f.nouns)}`;
  if (f.noun) return `${sign}${plural(n, f.noun)}`;
  return `${sign}${n}`;
}

/**
 * One side of a row: `{ state, value, text, tone }`.
 *   value    a real reading
 *   entries  the weekly server job only counted how often the goal was logged
 *   empty    the goal was on record that week, with no number yet
 *   missing  the week holds nothing for this goal
 */
/** A reading of a kind whose old captures lost their unit, saved with minutes. */
const hasMinutes = (reading, spec) => Boolean(formatFor(spec).unitLost) && reading?.unit === "min";

export function readSide(snapshot, goalId, spec) {
  const reading = snapshot?.goalReadings?.[goalId];
  if (!reading) return { state: "missing", value: null, text: "Not captured", tone: "neutral", reading: null };
  if (Number.isFinite(reading.cumulative)) {
    const met = reading.windowMet;
    return {
      state: "value",
      value: reading.cumulative,
      text: hasMinutes(reading, spec) ? `${round1(reading.cumulative)} min` : readingText(reading.cumulative, spec),
      tone: met === true ? "mint" : reading.onPace === true ? "sky" : met === false ? "peach" : "neutral",
      standing: met === true ? "On target" : reading.onPace === true ? "Up to date" : met === false ? "Below target" : null,
      reading,
    };
  }
  if (Number.isFinite(reading.weekContribution)) {
    return {
      state: "entries",
      value: null,
      entries: reading.weekContribution,
      text: `${reading.weekContribution} logged`,
      tone: "neutral",
      reading,
    };
  }
  return {
    state: "empty",
    value: null,
    text: spec?.delegated?.delegated ? "Tracked elsewhere" : "No reading",
    tone: "neutral",
    reading,
  };
}

/** Why a side has no number, as the end of "Cannot compare, …". */
function whyNot(side, snapshot, spec, name) {
  if (side.state === "entries") return `${name} only counted entries`;
  if (side.state === "empty") return `no reading in ${name}`;
  if (Object.keys(snapshot?.goalReadings || {}).length === 0) return `${name} was saved without goal readings`;
  if (hasGap(snapshot, "provider-metrics") && SPEC_KIND_META[spec?.widget]?.variant === SPEC_VARIANTS.AUTO) {
    return `${name} was saved without provider data`;
  }
  return `not captured in ${name}`;
}

const RESTART_CADENCE = { monthly: "month", quarterly: "quarter", yearly: "year" };

/**
 * The period whose running total started over between two readings ("month",
 * "quarter", "year"), or null: 30 PRs last quarter against 2 in this one is
 * not a fall. Without the tracker's kind, assume the same.
 */
export function restartsBetween(a, b, spec) {
  const period = RESTART_CADENCE[b.reading?.cadence];
  if (!period || a.reading?.cadenceWindow === b.reading.cadenceWindow) return null;
  return formatFor(spec).restarts || !KIND[spec?.widget] ? period : null;
}

/** The change between two sides of one goal. `share` (0 to 1) sizes the bar. */
export function goalChange({ a, b, older, newer, spec, better, names }) {
  const none = (text) => ({ comparable: false, delta: null, dir: 0, share: 0, text });
  if (a.state === "entries" && b.state === "entries") {
    const d = b.entries - a.entries;
    const text = d ? `${d > 0 ? "+" : "−"}${plural(Math.abs(d), "entry", "entries")} logged` : "Same number logged";
    return { comparable: true, delta: d, dir: 0, share: 0, text };
  }
  if (a.value == null && b.value == null && a.state === b.state && a.state !== "missing") {
    return none(spec?.delegated?.delegated ? "Tracked outside the app" : "No reading in either week");
  }
  if (a.value == null) return none(`Cannot compare, ${whyNot(a, older, spec, names.older)}`);
  if (b.value == null) return none(`Cannot compare, ${whyNot(b, newer, spec, names.newer)}`);
  const f = formatFor(spec);
  const minutes = hasMinutes(a.reading, spec) && hasMinutes(b.reading, spec);
  if (f.unitLost && !minutes) return none("Cannot compare, the unit was not saved");

  const period = restartsBetween(a, b, spec);
  if (period) return none(`New ${period}, the count started over`);

  const delta = round1(b.value - a.value);
  const was = a.reading.windowMet;
  const is = b.reading.windowMet;
  const flip = was === false && is === true ? ", now on target" : was === true && is === false ? ", no longer on target" : "";
  if (!delta) return { comparable: true, delta: 0, dir: 0, share: 0, text: `No change${flip}` };
  const scale = f.scale || Math.max(Math.abs(a.value), Math.abs(b.value), Math.abs(b.reading.target?.value || 0));
  return {
    comparable: true,
    delta,
    dir: changeDirection(delta, better),
    share: Math.min(1, Math.max(0.12, Math.abs(delta) / scale)),
    text: `${minutes ? `${delta > 0 ? "+" : "−"}${Math.abs(delta)} min` : deltaText(delta, spec)}${flip}`,
  };
}

const getSpec = (specs, id) => (specs instanceof Map ? specs.get(id) : specs?.[id]);

/**
 * Every goal that either week knows, in the order of the goal tree, plus how
 * many tracked goals neither week holds and how many readings belong to goals
 * that are gone. Pass `older: null` to read one week alone.
 */
export function compareGoals({ older, newer, goals, specs, names, beforeAfterFor }) {
  const rows = [];
  const inTree = new Set();
  let unread = 0;
  for (const l1 of goals?.l1s || []) {
    for (const goal of [l1, ...(l1.l2s || [])]) {
      if (!goal?.id || inTree.has(goal.id)) continue;
      inTree.add(goal.id);
      const spec = getSpec(specs, goal.id);
      const a = readSide(older, goal.id, spec);
      const b = readSide(newer, goal.id, spec);
      if (a.state === "missing" && b.state === "missing") {
        if (spec) unread += 1;
        continue;
      }
      const reading = b.reading || a.reading;
      const better = goalDirection(spec, reading, spec && beforeAfterFor ? beforeAfterFor(spec, goal) : null);
      rows.push({
        id: goal.id,
        title: goal.title || "Untitled goal",
        parent: goal === l1 ? null : l1.title || null,
        target: reading.target || null,
        cadence: reading.cadence || null,
        a,
        b,
        change: older ? goalChange({ a, b, older, newer, spec, better, names }) : null,
      });
    }
  }
  const stored = new Set([...Object.keys(older?.goalReadings || {}), ...Object.keys(newer?.goalReadings || {})]);
  const removed = [...stored].filter((id) => !inTree.has(id)).length;
  return { rows, unread, removed };
}

/** Counts for the sentence on top of the page. */
export function tally(changes) {
  const out = { total: changes.length, better: 0, worse: 0, unknown: 0 };
  for (const c of changes) {
    if (c.delta == null) out.unknown += 1;
    else if (c.dir > 0) out.better += 1;
    else if (c.dir < 0) out.worse += 1;
  }
  return out;
}

/**
 * `{ title, detail }` — what the comparison comes to, in two short lines.
 * `goalsKnown: false` (the goals failed to load) leaves the goals unmentioned.
 */
export function comparisonSummary({ older, newer, same, rows, metrics, goalsKnown = true }) {
  if (same || !older) {
    return { title: "Pick two different weeks to compare", detail: "Tap From, then a week, then a second week." };
  }
  const years = parseWeekLabel(older.week)?.year !== parseWeekLabel(newer.week)?.year;
  const span = `${weekName(older.week, years)} to ${weekName(newer.week, years).toLowerCase()}`;
  const g = tally(rows.map((r) => r.change));
  const m = tally(metrics);
  const count = (t, noun) =>
    `${t.better} of ${plural(t.total, noun)} improved${t.worse ? `, ${t.worse} slipped` : ""}`;
  const goalsLine = g.total > 0 && g.unknown < g.total ? count(g, "goal") : null;
  const metricsLine = m.unknown < m.total ? count(m, "headline number") : null;
  const apart = weeksBetween(older.week, newer.week);
  const detail = [
    apart > 0 ? `${plural(apart, "week")} apart.` : null,
    goalsLine && metricsLine ? `${metricsLine}.` : null,
    metricsLine ? null : "Headline numbers could not be compared.",
    g.total > 0 && g.unknown > 0
      ? goalsLine
        ? `${plural(g.unknown, "goal")} could not be compared.`
        : "No goal could be compared."
      : null,
    goalsKnown && g.total === 0 ? "Neither week holds goal readings." : null,
  ].filter(Boolean);
  return { title: `${span}: ${goalsLine || metricsLine || "nothing to compare"}`, detail: detail.join(" ") };
}
