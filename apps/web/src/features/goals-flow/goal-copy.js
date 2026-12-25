/**
 * The sentences the map and the goal page say about a goal, worked out from
 * the status, cadence windows and dates other files already derived. Pure:
 * plain data in, strings out, nothing invented when a fact is missing.
 */

import { GOAL_STATUS, SPEC_KIND_META, SPEC_VARIANTS, periodWords } from "@espace-devhub/shared/goal-specs";

const DAY = 86_400_000;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const round = (n) => (Number.isInteger(n) ? n : Math.round(n * 10) / 10);

export const goalTitle = (item) => item?.goal?.title || item?.spec?.title || "(untitled)";

/** The windows a person still has to fill: ended, nothing logged, not settled. */
export const owedWindows = (cyc) => (cyc?.windows || []).filter((w) => w.state === "owed");

/** "3 weeks to fill" / "Nothing to fill right now". */
export function toFillLine(cyc) {
  const n = owedWindows(cyc).length;
  const [one, many] = periodWords(cyc?.cadence);
  return n > 0 ? `${plural(n, one, many)} to fill` : "Nothing to fill right now";
}

/**
 * Where a goal stands, in a line or two.
 * @param {object} item     a row from `useGoalRows` (`goal`, `spec`, `status`, `invalidSpec`)
 * @param {object} [extra]  `hint`: the readiness sentence of a goal that isn't ready;
 *                          `reading`: its latest snapshot reading
 */
export function standsLine(item, { hint = "", reading = null } = {}) {
  const { spec, status, invalidSpec } = item;
  if (!spec) {
    return invalidSpec
      ? "Its saved tracker no longer passes validation. Re-analyze it to rebuild it."
      : "This goal has no tracker yet. Classify it to start measuring it.";
  }
  if (status.status === GOAL_STATUS.NEEDS_SETUP) return hint || status.description;

  const { logged, steps } = status;
  if (logged) {
    if (logged.due === 0) return "Nothing due yet.";
    const [one, many] = periodWords(status.cyc?.cadence);
    const done = `${logged.done} of ${plural(logged.due, one, many)} logged.`;
    if (logged.owed > 0) return `${done} ${logged.owed} still to fill.`;
    return status.reason ? `${done} ${status.reason}.` : done;
  }
  if (steps) return `${steps.done} of ${plural(steps.total, "step", "steps")} done.`;
  if (status.auto) {
    const raw = hasOwnNumber(spec) ? (reading?.cumulative ?? reading?.weekContribution) : null;
    const n = raw == null ? NaN : Number(raw);
    const base = "Measured from GitHub, GitLab or Jira.";
    const at = reading?.week ? ` in ${reading.week}` : "";
    return Number.isFinite(n) ? `Last snapshot read ${round(n)}${unitOf(spec)}${at}. Nothing to log.` : `${base} Nothing to log.`;
  }
  return status.reason ? `${status.reason}.` : status.description;
}

/** Kinds whose snapshot keeps a count of tickets or PRs, not the goal's own number. */
const NOT_ITS_NUMBER = new Set(["TICKET_CYCLE", "CODE_RUBRIC"]);
const LOGGED_NUMBERS = new Set(["COUNTER", "SCALE", "DATE_LOG"]);

/** Do this tracker's snapshot readings hold the number the goal is judged on? */
export function hasOwnNumber(spec) {
  if (!spec || NOT_ITS_NUMBER.has(spec.widget)) return false;
  return LOGGED_NUMBERS.has(spec.widget) || SPEC_KIND_META[spec.widget]?.variant === SPEC_VARIANTS.AUTO;
}

/** Kinds whose number is a share, whether or not the tracker names a unit. */
const SHARES = new Set(["LINKAGE", "FIRST_PASS_RATE", "ASSISTED_SHARE", "LABEL_SHARE", "TICKET_TYPE_SHARE", "DEFECT_RATE", "BUILD_PASS_RATE"]);

/** "%" sticks to the number; a word stands apart; no unit says nothing. */
export function unitOf(spec) {
  const share = SHARES.has(spec?.widget) && spec.source?.labelMode !== "count";
  const unit = spec?.tierScale?.unit || spec?.manual?.unit || (share ? "%" : "");
  if (!unit) return "";
  return unit === "%" ? "%" : ` ${unit}`;
}

/** How the goal is measured: who logs it, and how often. */
export function measuredLine(spec, cadence) {
  if (!spec) return "Not measured yet.";
  if (spec.delegated?.delegated) return "Judged by someone else.";
  const auto = SPEC_KIND_META[spec.widget]?.variant === SPEC_VARIANTS.AUTO && spec.kind !== SPEC_VARIANTS.HYBRID;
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
 * What stands out about the goal right now: the missed windows by name, the
 * window open today, the days left. One to three short sentences, or the
 * status's own description when there is nothing more specific to say.
 */
export function noticedLines({ status, goal, now = Date.now() }) {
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
  const current = cyc?.windows?.[cyc.currentIndex];
  if (current && current.state === "current") {
    const days = Math.max(1, Math.ceil((current.end - now) / DAY));
    out.push(`This ${one} (${current.label}) is still open, ${plural(days, "day", "days")} left.`);
  }
  const due = goal?.dueDate ? Date.parse(goal.dueDate) : NaN;
  if (Number.isFinite(due)) {
    const days = Math.ceil((due + DAY - now) / DAY);
    if (days > 0 && days <= 60) out.push(`${plural(days, "day", "days")} until the goal is due.`);
    else if (days <= 0) out.push("Its due date has passed.");
  }
  if (out.length === 0) out.push(status?.reason ? `${status.reason}.` : status?.description);
  return out.filter(Boolean);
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
