/**
 * One goal's saved weeks as points on a line. Pure.
 *
 * The axis is the calendar, so a week nobody saved is a gap like a week
 * without a number. A gap is never zero, and a running total that starts
 * over with its month or quarter starts a new line, so it can't look like a
 * fall.
 */

import { readSide, restartsBetween, weeksBetween } from "./compare-weeks";

const WEEKS = 8;

/** The store counts a failed load as fetched, so an error with nothing saved comes first. */
export function trendState({ fetched, othersReady, error, saved }) {
  if (error && saved === 0) return "failed";
  return fetched && othersReady ? "ready" : "loading";
}

/** The newest eight saved weeks, or the eight around an older marked one. Newest first, like the store. */
function windowOf(snapshots, markWeek) {
  const at = snapshots.findIndex((s) => s.week === markWeek);
  if (at < WEEKS) return snapshots.slice(0, WEEKS);
  const start = Math.min(at - WEEKS / 2, snapshots.length - WEEKS);
  return snapshots.slice(start, start + WEEKS);
}

/**
 * `points`, oldest first: `{ week, x, value, text, marked, joins, restart }`.
 * `x` counts calendar weeks from the first one, `joins` draws a line from the
 * point before, `restart` names the period that began here.
 */
export function trendPoints({ snapshots, goalId, spec, markWeek = null }) {
  const weeks = windowOf(snapshots ?? [], markWeek).reverse();
  const sides = weeks.map((s) => readSide(s, goalId, spec));
  const points = weeks.map((s, i) => {
    const side = sides[i];
    const before = sides[i - 1];
    // The last number before this one, however many gaps lie between.
    const last = sides.slice(0, i).findLast((x) => x.value !== null);
    const restart = side.value !== null && last ? restartsBetween(last, side, spec) : null;
    return {
      week: s.week,
      x: weeksBetween(weeks[0].week, s.week),
      value: side.value,
      text: side.value === null ? null : side.text,
      marked: s.week === markWeek,
      joins:
        side.value !== null &&
        before?.value != null &&
        weeksBetween(weeks[i - 1].week, s.week) === 1 &&
        !restart &&
        // Some old captures lost their unit, so the two can't share a line.
        before.reading.unit === side.reading.unit,
      restart,
    };
  });
  const target = sides.findLast((s) => Number.isFinite(s.reading?.target?.value))?.reading.target ?? null;
  return { points, readings: points.filter((p) => p.value !== null).length, target };
}

/**
 * Why there is no line to draw, and where to go about it: `next` is
 * "snapshots" to save a week, "goal" to see what it is measured from. Null
 * when there is a trend. `saved` counts every snapshot, not only these points.
 */
export function emptyTrend({ points, readings }, saved) {
  if (readings >= 2) return null;
  if (readings === 1) {
    const p = points.find((x) => x.value !== null);
    return { text: `One reading so far: ${p.text} in ${p.week.split("-")[0]}. The next one starts the trend.`, next: "snapshots" };
  }
  if (saved === 0) return { text: "A trend needs two saved weeks.", next: "snapshots" };
  const which = saved === 1 ? "Your one saved week has no number" : `None of your ${saved > points.length ? "last " : ""}${points.length} saved weeks has a number`;
  return { text: `${which} for this goal. Check what it is measured from.`, next: "goal" };
}
