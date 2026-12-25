/**
 * The saved plan laid out in time: the days behind, today, the days ahead
 * and the end of the cycle. Which actions are late, due or done comes from
 * `groupActions` (plan-checklist.js); this only decides the row each is on.
 * Days are the user's own, as YYYY-MM-DD. Pure.
 */

import { DAY_MS, fullDate, shortDate } from "@/lib/date";
import { groupActions, weekEnd } from "./plan-checklist";

/** Days further back than this share one "Earlier" row. */
const PAST_DAYS = 14;

const utc = (day) => Date.parse(`${day}T00:00:00Z`);
const addDays = (day, n) => new Date(utc(day) + n * DAY_MS).toISOString().slice(0, 10);
const daysBetween = (from, to) => Math.round((utc(to) - utc(from)) / DAY_MS);
/** Midnight local time: a bare date would be read as UTC and can show the day before. */
const local = (day) => `${day}T00:00:00`;

/** A cycle is a calendar year. */
export const cycleEnd = (today) => `${today.slice(0, 4)}-12-31`;

/** "Dec 28", with the year when it isn't this one. */
export const dayLabel = (day, today) => (day.slice(0, 4) === today.slice(0, 4) ? shortDate : fullDate)(local(day));

/** "today", "tomorrow", "in 5 days", "2 days ago". */
export function relativeDay(day, today) {
  const n = daysBetween(today, day);
  if (n === 0) return "today";
  if (n === 1) return "tomorrow";
  if (n === -1) return "yesterday";
  return n > 0 ? `in ${n} days` : `${-n} days ago`;
}

const sentence = (text) => text[0].toUpperCase() + text.slice(1);

/** "Nov 12", "Jan 10 – 16" or "Nov 29 – Dec 5". */
export function spanLabel(from, to, today) {
  if (from === to) return dayLabel(from, today);
  // "Jan 10 – 16" in one month, "Nov 29 – Dec 5" across two.
  if (from.slice(0, 7) !== to.slice(0, 7)) return `${dayLabel(from, today)} – ${dayLabel(to, today)}`;
  const year = from.slice(0, 4);
  return `${shortDate(local(from))} – ${Number(to.slice(8))}${year === today.slice(0, 4) ? "" : `, ${year}`}`;
}

/** The row an action with a date belongs to, without its actions. */
function rowOf(due, today, end) {
  if (due === today) return null;
  if (due < addDays(today, -PAST_DAYS)) return { key: "earlier", kind: "past", label: "Earlier" };
  if (due === end) return null;
  const nearEnd = addDays(weekEnd(today), 7);
  const kind = due < today ? "past" : due > end ? "after" : "ahead";
  if (due <= nearEnd) return { key: due, kind, label: dayLabel(due, today), note: sentence(relativeDay(due, today)) };
  // Further ahead, a row is a week. The end of the cycle cuts its week in two.
  const saturday = weekEnd(due);
  const sunday = addDays(saturday, -6);
  const from = kind === "after" && sunday <= end ? addDays(end, 1) : sunday;
  const to = kind === "ahead" && saturday >= end ? addDays(end, -1) : saturday;
  const weeks = daysBetween(weekEnd(today), saturday) / 7;
  return { key: `${kind}-${from}`, kind, label: spanLabel(from, to, today), note: `In ${weeks} weeks` };
}

/**
 * The rows, top to bottom: past days (the late actions are here), "today"
 * (always), days and then weeks ahead, actions without a date, the end of
 * the cycle (always), and anything dated after it.
 *
 * Row: `{ key, kind, label, note, actions, late, done }`, where `kind` is
 * past · today · ahead · none · end · after, `late` counts late actions and
 * `done` says every action in it is done.
 *
 * `ghost` (`{ id, title, due }`) is an action a suggested move takes away from
 * `due`: that day's row is there and has `ghost: { id, title }`, outside `actions`.
 */
export function buildTimeline(goals, today, { hideDone = false, ghost = null } = {}) {
  const end = cycleEnd(today);
  const all = groupActions(goals, today).flatMap((g) => g.actions.map((a) => ({ ...a, group: g.key })));
  // Placed like an action, then taken out of its row again.
  const left = ghost ? [{ ...ghost, ghost: true }] : [];
  const actions = [...all.filter((a) => !hideDone || !a.done), ...left];
  const dated = actions.filter((a) => a.due).sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0));

  const rows = new Map();
  for (const a of dated) {
    const row = rowOf(a.due, today, end);
    if (!row) continue;
    if (!rows.has(row.key)) rows.set(row.key, { ...row, actions: [] });
    rows.get(row.key).actions.push(a);
  }
  const earlier = rows.get("earlier");
  if (earlier) earlier.note = spanLabel(earlier.actions[0].due, earlier.actions.at(-1).due, today);

  const of = (kind) => [...rows.values()].filter((r) => r.kind === kind);
  const on = (day) => dated.filter((a) => a.due === day);
  const undated = actions.filter((a) => !a.due);
  const lastDay = today === end;
  return [
    ...of("past"),
    { key: "today", kind: "today", label: "Today", note: lastDay ? "The cycle closes" : dayLabel(today, today), actions: on(today) },
    ...of("ahead"),
    ...(undated.length > 0 ? [{ key: "none", kind: "none", label: "No date", note: "Any time", actions: undated }] : []),
    ...(lastDay ? [] : [{ key: "end", kind: "end", label: dayLabel(end, today), note: "The cycle closes", actions: on(end) }]),
    ...of("after"),
  ].map(({ actions: placed, ...r }) => {
    const own = placed.filter((a) => !a.ghost);
    return {
      ...r,
      actions: own,
      ...(own.length < placed.length ? { ghost: { id: ghost.id, title: ghost.title } } : {}),
      late: own.filter((a) => a.group === "late").length,
      done: own.length > 0 && own.every((a) => a.done),
    };
  });
}

/** What is left, for the counters, and the one action to do next (late first, undated last). */
export function timelineSummary(goals, today) {
  const groups = groupActions(goals, today);
  const count = (key) => groups.find((g) => g.key === key)?.actions.length ?? 0;
  const [next = null] = groups.filter((g) => g.key !== "done").flatMap((g) => g.actions);
  return { late: count("late"), week: count("week"), later: count("later"), none: count("none"), done: count("done"), next };
}

/** One sentence about the next action; null when everything is done. */
export function nextLine({ late, next }, today) {
  if (!next) return null;
  const name = `“${next.title}”`;
  if (late > 0) return `${late === 1 ? "1 action is" : `${late} actions are`} late. Start with ${name}.`;
  return next.due ? `Next: ${name}, due ${relativeDay(next.due, today)}.` : `Next: ${name}. It has no date.`;
}

/**
 * The progress bar's blocks: one per action, or `max` when there are more.
 * It is only full when everything is done, and never empty once one is.
 */
export function progressBlocks(done, total, max = 24) {
  const size = Math.min(total, max);
  const filled = total === 0 ? 0 : done === total ? size : done === 0 ? 0 : Math.max(1, Math.floor((done / total) * size));
  return Array.from({ length: size }, (_, i) => i < filled);
}
