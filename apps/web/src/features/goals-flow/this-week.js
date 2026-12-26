/**
 * What needs the person this week, worst first. Pure: it only reads what the
 * goal pages and the Plan page already worked out (the rows of `useGoalRows`,
 * the plan's own "late" and "this week" groups), so Home can't say something
 * they don't.
 */

import { GOAL_STATUS, periodWords } from "@espace-devhub/shared/goal-specs";
import { partlyWords } from "@/features/goal-inputs";
import { goalTitle, owedWindows } from "./goal-copy.js";

const DAY = 86_400_000;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const days = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);

/** What can be done about a goal that can't be logged yet. The other reasons wait for someone else. */
export const SETUP = { ANSWERS: "answers", REJECTED: "rejected" };

const LATE = "peach";
const SOON = "lemon";
const SETTLE = "lav";

function planItem(action, today) {
  const n = days(today, action.due);
  const when = n < 0 ? `${plural(-n, "day", "days")} late` : n === 0 ? "due today" : n === 1 ? "due tomorrow" : `due in ${n} days`;
  return {
    key: `plan:${action.id}`,
    rank: n < 0 ? 1 : 3,
    order: n,
    tone: n < 0 ? LATE : SOON,
    title: action.title,
    detail: `In your plan, ${when}`,
    short: when,
    to: { plan: true },
  };
}

/** The period open today, when it ends within a week and isn't filled, or only `partly`. */
function closing({ cyc, partly }, now) {
  const w = cyc?.windows?.[cyc.currentIndex];
  const part = partly?.get(w?.key) ?? null;
  if (w?.state !== "current" && !part) return null;
  const left = Math.ceil((w.end - now) / DAY);
  return left > 0 && left <= 7 ? { left, part } : null;
}

/** A plain count can be logged from here: one tap, no other field to fill. */
function oneTap({ goal, spec }) {
  if (spec.widget !== "COUNTER" || spec.kind === "HYBRID") return null;
  // An entry on a goal someone assigned can be corrected, never taken back.
  return { goalId: goal.id, unit: spec.manual?.unit || null, keeps: Boolean(goal.assigned) };
}

function goalItem(item, now) {
  const { goal, spec, status, invalidSpec, setup } = item;
  const base = { key: `goal:${goal.id}`, title: goalTitle(item), to: { goalId: goal.id } };
  if (setup === SETUP.REJECTED) {
    return { ...base, rank: 0, order: 0, tone: LATE, detail: "Your manager sent the tracker back", short: "sent back" };
  }
  if (invalidSpec || !spec || status.status === GOAL_STATUS.NEEDS_SETUP || status.auto) return null;
  const cyc = status.cyc;
  const [one, many] = periodWords(cyc?.cadence);
  const owed = owedWindows(cyc);
  // A scorecard has no periods of its own: its parts owe them.
  const n = owed.length || (status.logged?.owed ?? 0);
  if (n > 0) {
    const missed = owed.length === 0 ? `${plural(n, "check-in", "check-ins")} with nothing logged` : n === 1 ? `${owed[0].label} has nothing logged` : `${plural(owed.length, one, many)} with nothing logged, since ${owed[0].label}`;
    return { ...base, rank: 2, order: -n, tone: LATE, detail: missed, short: "nothing logged" };
  }
  const open = closing(status, now);
  if (!open) return null;
  const what = open.part ? partlyWords(open.part) : "nothing logged";
  return {
    ...base,
    rank: 4,
    order: open.left,
    tone: SOON,
    detail: `This ${one}: ${what}, ${plural(open.left, "day", "days")} left`,
    short: `${plural(open.left, "day", "days")} left`,
    log: open.part ? null : oneTap(item),
  };
}

/** Goals that wait for the same step are one thing to do. */
function together(items, rank, one, many, detail, to) {
  if (items.length === 0) return [];
  const single = items.length === 1;
  return [{
    key: `setup:${rank}`,
    rank,
    order: 0,
    tone: SETTLE,
    title: single ? goalTitle(items[0]) : many(items.length),
    detail: single ? one : detail,
    to: to ?? { goalId: items[0].goal.id },
  }];
}

/**
 * @param {object} o
 * @param {Array} o.items      every goal: rows of `useGoalRows`, with `setup` (SETUP) where it applies
 * @param {Array} [o.plan]     the saved plan's late and this-week actions, `{ id, title, due }`
 * @param {number} [o.proposals]  trackers waiting for a review
 * @param {string} o.today     YYYY-MM-DD, the user's own day
 * @param {number} o.now       ms
 * @returns {Array<{ key, tone, title, detail, short?, to, dated, log? }>} `to` is one of
 *   `{ goalId }`, `{ plan }`, `{ proposals }`, `{ classify }`; `log` is `{ goalId, unit, keeps }`;
 *   `short` is `detail` in two or three words, where the title is enough of the rest;
 *   `dated` says it is about a day, not about setting something up.
 */
export function thisWeek({ items, plan = [], proposals = 0, today, now }) {
  const waiting = items.filter((x) => x.setup === SETUP.ANSWERS);
  const bare = items.filter((x) => !x.spec);
  const out = [
    ...plan.map((a) => planItem(a, today)),
    ...items.map((x) => goalItem(x, now)).filter(Boolean),
    ...(proposals > 0
      ? [{
          key: "proposals",
          rank: 5,
          order: 0,
          tone: SETTLE,
          title: `${plural(proposals, "suggested tracker", "suggested trackers")} to review`,
          detail: "Nothing is measured until you accept",
          to: { proposals: true },
        }]
      : []),
    ...together(waiting, 6, "Its tracker needs a few answers", (n) => `${n} trackers need a few answers`, "They can't be logged until then"),
    // The ones with a suggestion to review are in the line above.
    ...(bare.length > proposals ? together(bare, 7, "Has no tracker yet", (n) => `${n} goals have no tracker yet`, "They aren't in any percentage", { classify: true }) : []),
  ];
  return out
    .map((x, i) => ({ x, i }))
    .sort((a, b) => a.x.rank - b.x.rank || a.x.order - b.x.order || a.i - b.i)
    .map(({ x: { rank, order: _o, ...item } }) => ({ ...item, dated: rank < 5 }));
}
