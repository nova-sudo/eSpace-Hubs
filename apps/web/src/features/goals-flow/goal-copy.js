/**
 * The sentences the map and the goal page say about a goal, worked out from
 * the status, cadence windows and dates other files already derived. Pure:
 * plain data in, strings out, nothing invented when a fact is missing.
 */

import { GOAL_STATUS, SPEC_KIND_META, SPEC_VARIANTS, goalNeeds, periodWords } from "@espace-devhub/shared/goal-specs";
import { hasOwnNumber, isScorecard, partlyWords, scorecardMeasured, unitOf } from "@/features/goal-inputs";

export { hasOwnNumber, unitOf };

const DAY = 86_400_000;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const round = (n) => (Number.isInteger(n) ? n : Math.round(n * 10) / 10);

export const goalTitle = (item) => item?.goal?.title || item?.spec?.title || "(untitled)";

/** The windows a person still has to fill: ended, nothing logged, not settled. */
export const owedWindows = (cyc) => (cyc?.windows || []).filter((w) => w.state === "owed");

const daysLeftIn = (end, now) => Math.max(1, Math.ceil((end - now) / DAY));

/**
 * What is there to fill: "3 weeks to fill", "W52 is open, 2 days left",
 * "Q4 is partly filled, 3 of 7 fields", "Q4 is open: 2 more to reach 6", or
 * that nothing is.
 * @param {object} cyc
 * @param {{ partly?: Map, target?: object, now?: number }} [extra]  `status.partly` and `status.target`
 */
export function toFillLine(cyc, { partly = null, target = null, now = Date.now() } = {}) {
  const n = owedWindows(cyc).length;
  const [one, many] = periodWords(cyc?.cadence);
  if (n > 0) return `${plural(n, one, many)} to fill`;
  const current = cyc?.windows?.[cyc.currentIndex];
  const part = partly?.get(current?.key);
  if (current?.state === "current" || part?.done === 0) return `${current.label} is open, ${plural(daysLeftIn(current.end, now), "day", "days")} left`;
  if (part) return `${current.label} is ${partlyWords(part)}`;
  // Logged, but the number can still grow to its target before the period ends.
  const growing = target?.adds && target.short > 0 && (target.verdict === "behind" || target.verdict === "on_track");
  if (current?.state === "filled" && growing) return `${current.label} is open: ${round(target.short)} more to reach ${round(target.need)}`;
  return "Nothing to fill right now";
}

/**
 * Where a goal stands: its number against its target when it has both, then
 * how much is logged. Two facts, because a goal can be logged in full and
 * still miss its target.
 * @param {object} item     a row from `useGoalRows` (`goal`, `spec`, `status`, `invalidSpec`)
 * @param {object} [extra]  `hint`: the readiness sentence of a goal that isn't ready;
 *                          `reading`: its latest snapshot reading
 */
export function standsLine(item, extra) {
  const target = targetSentence(item.status);
  return [target, loggingLine(item, extra)].filter(Boolean).join(" ");
}

/** "275 minutes, over the 120 limit.", or null. */
export function targetSentence(status) {
  return status?.target?.line ? `${status.target.line}.` : null;
}

/** The logging half of `standsLine`; null when the target sentence already says it. */
export function loggingLine(item, { hint = "", reading = null } = {}) {
  const { spec, status, invalidSpec } = item;
  if (!spec) {
    return invalidSpec
      ? "Its saved tracker no longer passes validation. Re-analyze it to rebuild it."
      : "This goal has no tracker yet. Classify it to start measuring it.";
  }
  if (status.status === GOAL_STATUS.NEEDS_SETUP) return hint || status.description;

  const { logged, steps, missing } = status;
  if (logged) {
    if (logged.due === 0) return "Nothing due yet.";
    const [one, many] = status.parts ? ["check-in", "check-ins"] : periodWords(status.cyc?.cadence);
    const parts = [...(status.partly?.values() || [])];
    const part = parts.length === 0 ? "" : `, ${parts.length} ${parts.every((p) => p.done === 0) ? "with nothing filled in" : "only partly filled"}`;
    const done = `${logged.done} of ${plural(logged.due, one, many)} logged${part}.`;
    if (logged.owed > 0) return `${done} ${logged.owed} still to fill.`;
    return status.reason ? `${done} ${status.reason}.` : done;
  }
  if (steps) return status.target ? null : `${steps.done} of ${plural(steps.total, "step", "steps")} done.`;
  if (status.auto) {
    const raw = hasOwnNumber(spec) ? (reading?.cumulative ?? reading?.weekContribution) : null;
    const n = raw == null ? NaN : Number(raw);
    const at = reading?.week ? ` in ${reading.week}` : "";
    const read = !status.target && Number.isFinite(n) ? `Last snapshot read ${round(n)}${unitOf(spec)}${at}.` : null;
    if (missing && !missing.partial) {
      const known = read || status.target;
      return `${read ? `${read} ` : ""}Connect ${missing.label} to ${known ? "keep reading" : "measure"} this goal.`;
    }
    // "Nothing to log" would hide a runbook link or a repo that is still missing.
    const needs = goalNeeds(spec);
    const todo = needs.length ? `Still needed: ${needs[0].text}${needs.length > 1 ? `, and ${needs.length - 1} more` : ""}.` : "Nothing to log.";
    if (status.target) return todo;
    return `${read || "Measured from your connected tools."} ${todo}`;
  }
  return status.reason ? `${status.reason}.` : status.description;
}

/** How the goal is measured: who logs it, and how often. `missing`: status.missing. */
export function measuredLine(spec, cadence, missing = null) {
  if (!spec) return "Not measured yet.";
  if (spec.delegated?.delegated) return "Judged by someone else.";
  if (isScorecard(spec)) return scorecardMeasured(spec);
  const auto = SPEC_KIND_META[spec.widget]?.variant === SPEC_VARIANTS.AUTO && spec.kind !== SPEC_VARIANTS.HYBRID;
  if (auto && missing) return `Read from ${missing.label} once connected. You don't log anything.`;
  if (auto) return "Read from your connected tools. You don't log anything.";
  const [one] = periodWords(cadence);
  return one === "period" ? "You log it yourself." : `You log it yourself, once a ${one}.`;
}

/** "Due 31 Dec 2026", or null. */
export function dueLine(goal) {
  const due = dayLabel(goal?.dueDate);
  return due ? `Due ${due}` : null;
}

/** "Goal weight 20% · due 31 Dec 2026", or null when neither is set. */
export function weightLine(goal) {
  const due = dayLabel(goal?.dueDate);
  const parts = [goal?.weightage ? `Goal weight ${goal.weightage}%` : null, due ? `due ${due}` : null].filter(Boolean);
  if (parts.length === 0) return null;
  const line = parts.join(" · ");
  return line[0].toUpperCase() + line.slice(1);
}

function dayLabel(iso) {
  const t = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return null;
  return new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/**
 * What stands out about the goal right now, most useful first: the missed
 * windows by name, what is still missing to its target, the window open
 * today, the days left. Never empty.
 */
export function noticedLines(facts) {
  const out = insightLines({ ...facts, open: true, max: Infinity });
  if (out.length > 0) return out;
  const { status } = facts;
  return [status?.reason ? `${status.reason}.` : status?.description].filter(Boolean);
}

/**
 * The same facts for the goal page's summary: at most two, and none when there
 * is nothing worth saying. The open window and the days left are left out:
 * the heading over the form and the due date beside this already say them.
 */
export function insightLines({ status, goal, now = Date.now(), open = false, max = 2 }) {
  const out = [];
  const cyc = status?.cyc;
  const owed = owedWindows(cyc);
  const [one] = periodWords(cyc?.cadence);
  if (owed.length === 1) out.push(`${owed[0].label} ended with nothing logged.`);
  else if (owed.length > 1) {
    const consecutive = cyc.windows.indexOf(owed[owed.length - 1]) - cyc.windows.indexOf(owed[0]) === owed.length - 1;
    out.push(
      consecutive
        ? `${owed[0].label} to ${owed[owed.length - 1].label} ended with nothing logged.`
        : `${owed.length} ended with nothing logged, the first is ${owed[0].label}.`,
    );
  }
  const gap = gapLine(status?.target);
  if (gap) out.push(gap);
  const current = cyc?.windows?.[cyc.currentIndex];
  const part = status?.partly?.get(current?.key);
  if (open && part) out.push(`${current.label} is ${partlyWords(part)}.`);
  if (open && current && current.state === "current") {
    out.push(`This ${one} (${current.label}) is still open, ${plural(daysLeftIn(current.end, now), "day", "days")} left.`);
  }
  const due = goal?.dueDate ? Date.parse(goal.dueDate) : NaN;
  if (Number.isFinite(due)) {
    const days = Math.ceil((due + DAY - now) / DAY);
    if (days > 0 && days <= 60 && open) out.push(`${plural(days, "day", "days")} until the goal is due.`);
    else if (days <= 0) out.push("Its due date has passed.");
  }
  return out.slice(0, max);
}

/** "2 more in 7 days reaches the target.", or null when there is no gap to name. */
function gapLine(target) {
  if (!target || !(target.short > 0)) return null;
  const n = `${round(target.short)}${target.unit === "%" ? " points" : ""}`;
  if (target.verdict === "over_limit") {
    return target.adds ? `That is ${n} over, and it won't go down before the period ends.` : `Bringing it down by ${n} reaches the target.`;
  }
  if (target.verdict === "met" || target.verdict === "on_track" || !target.adds) return null;
  if (target.verdict === "missed") return `It ended ${n} short of the target.`;
  return target.daysLeft ? `${n} more in ${plural(target.daysLeft, "day", "days")} reaches the target.` : `${n} more reaches the target.`;
}

const SHORT = { day: "numeric", month: "short", timeZone: "UTC" };

/** "22 to 28 Nov" / "29 Nov to 5 Dec" for a [start, end) window. */
export function windowDates(w) {
  if (!Number.isFinite(w?.start) || !Number.isFinite(w?.end)) return "";
  const a = new Date(w.start);
  const b = new Date(w.end - 1);
  const last = b.toLocaleDateString("en-GB", SHORT);
  const first = a.toLocaleDateString("en-GB", SHORT);
  if (first === last) return last;
  const sameMonth = a.getUTCMonth() === b.getUTCMonth() && a.getUTCFullYear() === b.getUTCFullYear();
  return `${sameMonth ? a.getUTCDate() : first} to ${last}`;
}
