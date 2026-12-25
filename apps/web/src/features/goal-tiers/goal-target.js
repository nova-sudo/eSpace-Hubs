/**
 * Where a goal's own number stands against its target: the second fact about
 * a goal, beside its status. "Up to date" says the entries are in; this says
 * "275 minutes, over the 120 limit". Pure: the caller hands in the readings.
 *
 * The number is the one the goal's own tile shows, over the same span:
 *   counter       this period's sum against the target
 *   date log      every date against the target, over the whole cycle
 *   incidents     this period's downtime, or how many there were
 *   scale         the latest rating
 *   before/after  the latest "now" value
 *   checklist     steps ticked of all steps
 *   automatic     the reading the tile last published, else the last snapshot
 *   scorecard     its score, and how many parts are on target
 */

import {
  buildCycleWindows,
  composedCycleBounds,
  goalPace,
  paceMeta,
  SPEC_KINDS,
  SPEC_KIND_META,
  SPEC_VARIANTS,
} from "@espace-devhub/shared/goal-specs";
import { hasOwnNumber, numericTarget, unitOf } from "@/features/goal-inputs";
import { filterByPeriod, inferIncidentMode, isDefectEntry, latestDeliverables, summarizeDefects } from "@/lib/defects";
import { currentReadings, gradedReadingFor } from "./grade-numeric";

const DAY = 86_400_000;

/** Automatic numbers that add up over the quarter, so an even pace means something. */
const ADDS_UP = new Set(["MERGED_COUNT", "DEPLOY_FREQUENCY"]);
const DEFAULT_UNIT = { MERGED_COUNT: "PRs", REVIEW_ROUNDS: "rounds", TURNAROUND: "hours", TICKET_CYCLE: "days", DEPLOY_FREQUENCY: "deploys", RESTORE_TIME: "minutes" };

const isAuto = (spec) => SPEC_KIND_META[spec?.widget]?.variant === SPEC_VARIANTS.AUTO;
const isNumber = (v) => typeof v === "number" && Number.isFinite(v);

const fmt = (n) => String(Math.round(n * 10) / 10);
const withUnit = (n, unit) => `${fmt(n)}${n === 1 ? unit.replace(/^( [a-z]+[^s])s$/i, "$1") : unit}`;

/**
 * One goal against its target, or null when there is no target or no number.
 *
 * @param {object} f
 * @param {object} f.spec
 * @param {Array}  f.entries            the goal's own entries, oldest first
 * @param {object} [f.live]             the reading its tile last published
 * @param {object} [f.snapshot]         its latest snapshot reading (`week` optional)
 * @param {string} [f.dueDate]          when the goal is due
 * @param {number} [f.now]
 * @returns {{ have, need, expectedByNow, verdict, label, tone, line, daysLeft,
 *             short, unit }|null} `line` is a full fact without its full stop;
 *          `short` what is still missing. A scorecard has only label/tone/line.
 */
export function goalTarget({ spec, entries, live = null, snapshot = null, dueDate = null, now = Date.now() } = {}) {
  if (!spec) return null;
  const list = Array.isArray(entries) ? entries : [];
  const own = live?.widget === spec.widget ? live : null;
  const readings = currentReadings(spec, own, snapshot, now);
  if (spec.widget === SPEC_KINDS.SCORECARD) return scorecardFact(readings.live);
  const fact = isAuto(spec) ? autoFact(spec, readings, now) : loggedFact(spec, list, dueDate, now);
  if (!fact) return null;
  const pace = goalPace({ have: fact.have, target: fact.target, start: fact.start, end: fact.end, now });
  if (!pace) return null;
  const daysLeft = isNumber(fact.end) && fact.end > now ? Math.ceil((fact.end - now) / DAY) : null;
  const limit = fact.target.op === "<=";
  return {
    ...pace,
    ...paceMeta(pace.verdict, { op: fact.target.op, budget: fact.budget }),
    unit: fact.unit,
    daysLeft,
    short: limit ? Math.max(0, pace.have - pace.need) : Math.max(0, pace.need - pace.have),
    adds: Boolean(fact.adds),
    line: factLine(pace, fact, { limit, daysLeft }),
  };
}

function factLine(pace, fact, { limit, daysLeft }) {
  const { have, need, verdict } = pace;
  const { unit } = fact;
  const bound = unit === "%" ? `${fmt(need)}%` : fmt(need);
  const at = fact.at ? ` in ${fact.at}` : "";
  const left = daysLeft && verdict !== "met" ? `, ${daysLeft} ${daysLeft === 1 ? "day" : "days"} left` : "";
  if (limit) {
    if (verdict === "over_limit") return `${withUnit(have, unit)}${at}, over the ${bound} ${fact.budget ? "limit" : "target"}`;
    return `${withUnit(have, unit)}${at}, within the ${bound} ${fact.budget ? "limit" : "target"}`;
  }
  if (!fact.adds) {
    if (verdict === "met") return `${withUnit(have, unit)}${at}, meets the ${bound} target`;
    return `${withUnit(have, unit)}${at}, ${verdict === "over_limit" ? "over" : "below"} the ${bound} target`;
  }
  const count = `${fmt(have)} of ${withUnit(need, unit)}${at}`;
  if (verdict === "met") return have > need ? `${withUnit(have, unit)}${at}, past the ${fmt(need)} target` : `${count}, target met`;
  if (verdict === "missed") return `${count} when it ended`;
  return `${count}${left}`;
}

function scorecardFact(live) {
  if (!live || live.incomplete || !isNumber(live.score)) return null;
  const { pass, total } = live;
  if (!(total > 0)) return null;
  const all = pass === total;
  return {
    verdict: null,
    label: `${pass} of ${total} on target`,
    tone: all ? "mint" : pass === 0 ? "peach" : "lemon",
    line: `Scores ${fmt(live.score)}%, ${pass} of ${total} measured ${total === 1 ? "part" : "parts"} on target`,
  };
}

function autoFact(spec, { live, snapshot }, now) {
  const target = numericTarget(spec);
  // A snapshot of a lead time may be in minutes, hours or days: say nothing.
  if (!target || spec.widget === SPEC_KINDS.LEAD_TIME) return null;
  if (!hasOwnNumber(spec) && !isNumber(live?.score)) return null;
  const reading = gradedReadingFor(spec, [], { live, snapshot });
  if (!reading) return null;
  const fromLive = isNumber(live?.score);
  // The turnaround tile publishes days; its target and snapshots are in hours.
  const have = fromLive && spec.widget === SPEC_KINDS.TURNAROUND ? reading.value * 24 : reading.value;
  const named = unitOf(spec);
  const unit = named || (DEFAULT_UNIT[spec.widget] ? ` ${DEFAULT_UNIT[spec.widget]}` : "");
  const counts = ADDS_UP.has(spec.widget) || spec.source?.labelMode === "count";
  const quarter = counts && spec.source?.window === "quarter" ? quarterSpan(now) : {};
  return { have, target, unit, at: !fromLive && snapshot?.week ? snapshot.week : null, adds: counts, ...quarter };
}

function quarterSpan(now) {
  const d = new Date(now);
  const m = Math.floor(d.getUTCMonth() / 3) * 3;
  return { start: Date.UTC(d.getUTCFullYear(), m, 1), end: Date.UTC(d.getUTCFullYear(), m + 3, 1) };
}

function loggedFact(spec, entries, dueDate, now) {
  if (entries.length === 0) return null;
  const last = entries[entries.length - 1];
  if (spec.widget === SPEC_KINDS.MILESTONE) {
    const items = [...entries].reverse().find((e) => e?.value?.items?.length)?.value.items;
    if (!items) return null;
    return {
      have: items.filter((it) => it?.done).length,
      target: { op: ">=", value: items.length },
      unit: " steps",
      adds: true,
      ...cycleSpan(spec, entries, dueDate, now),
    };
  }
  const target = numericTarget(spec);
  if (!target) return null;
  const unit = unitOf(spec);
  switch (spec.widget) {
    case SPEC_KINDS.COUNTER: {
      const w = currentWindow(spec, now);
      const mine = w ? entries.filter((e) => e.ts >= w.start && e.ts < w.end) : entries;
      const have = mine.reduce((sum, e) => sum + (Number(e?.value) || 0), 0);
      return { have, target, unit, adds: true, ...(w ? { start: w.start, end: w.end } : cycleSpan(spec, entries, dueDate, now)) };
    }
    case SPEC_KINDS.DATE_LOG:
      return { have: entries.length, target, unit, adds: true, ...cycleSpan(spec, entries, dueDate, now) };
    case SPEC_KINDS.SCALE:
      return { have: Number(last?.value), target, unit: "" };
    case SPEC_KINDS.BEFORE_AFTER:
      return { have: Number(last?.value?.current ?? NaN), target, unit };
    case SPEC_KINDS.INCIDENT_LOG: {
      const count = inferIncidentMode(spec.manual?.unit || "minutes") === "count";
      const period = spec.manual?.target?.period || spec.manual?.cadence;
      const inPeriod = filterByPeriod(entries, period, now).filter(isDefectEntry);
      if (count && inPeriod.length === 0 && latestDeliverables(entries) == null) return null;
      const totals = summarizeDefects(inPeriod);
      return { have: count ? totals.count : totals.totalDowntime, target, unit: unit || " minutes", budget: true, adds: true };
    }
    default:
      return null;
  }
}

function currentWindow(spec, now) {
  const cycle = buildCycleWindows({ entries: [], cadence: spec.manual?.cadence, now, ...composedCycleBounds(spec) });
  return cycle.mode === "pip" ? null : (cycle.windows[cycle.currentIndex] ?? null);
}

/** From when the goal started counting to when it is due (the year's end without a date). */
function cycleSpan(spec, entries, dueDate, now) {
  const { cycleStart, trackingStart } = composedCycleBounds(spec);
  const year = new Date(now).getUTCFullYear();
  const due = dueDate ? Date.parse(dueDate) : NaN;
  return {
    start: Math.min(trackingStart ?? cycleStart ?? Date.UTC(year, 0, 1), ...entries.map((e) => e.ts).filter(isNumber)),
    end: Number.isFinite(due) ? due + DAY : Date.UTC(year + 1, 0, 1),
  };
}
