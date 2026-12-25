/**
 * Which day a DATE_LOG entry is for, and the timestamp that files it there.
 *
 * Periods are counted by an entry's `ts`, on UTC windows. The widget used to
 * stamp every entry "now", so a talk given in October and logged today
 * counted for this week. New entries are stamped inside their own day.
 */

const DAY = /^(\d{4})-(\d{2})-(\d{2})/;

/** Today on this person's calendar, "2026-12-25". */
export function todayDay(now = Date.now()) {
  const d = new Date(now);
  const two = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

/**
 * The day an entry is FOR: its date value, else the day it is filed under
 * (rows the period editor used to write hold `true` instead of a date).
 */
export function dayOfEntry(entry) {
  const day = typeof entry?.value === "string" ? realDay(entry.value) : null;
  return day ?? new Date(entry.ts).toISOString().slice(0, 10);
}

/**
 * `{ value, ts }` for a day, or `{ error }`. Today is stamped now, a past day
 * at noon UTC; a millisecond is added until the stamp is free, because
 * entries are told apart by it. `min` / `max` are the period being filled.
 */
export function dayEntry(day, { now = Date.now(), taken = [], min, max } = {}) {
  const real = typeof day === "string" ? realDay(day) : null;
  if (!real) return { error: "Pick a date." };
  if (real > todayDay(now)) return { error: "That date hasn't happened yet." };
  if ((min && real < min) || (max && real > max)) return { error: "That date is outside this period." };
  const noon = Date.parse(`${real}T12:00:00Z`);
  // Within a period the day alone decides, so a late evening can't tip over
  // the period's UTC edge.
  let ts = real === todayDay(now) && !min ? now : Math.min(noon, now);
  const used = new Set(taken);
  while (used.has(ts)) ts += 1;
  return { value: `${real}T00:00:00.000Z`, ts };
}

/** "Dec 25, 2026" for a day, whatever the viewer's time zone. */
export function dayLabel(day) {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

function realDay(text) {
  const day = DAY.exec(text)?.[0];
  if (!day) return null;
  const ms = Date.parse(`${day}T00:00:00Z`);
  return !Number.isNaN(ms) && new Date(ms).toISOString().startsWith(day) ? day : null;
}

/**
 * The time to file a new version of `entry` under. A past period is written at
 * its midpoint, and the newest time wins: a correction to a note logged late
 * that week was filed before it, so the old text stayed.
 */
export function tsAfter(ts, entry) {
  return entry && ts <= entry.ts ? entry.ts + 1 : ts;
}
