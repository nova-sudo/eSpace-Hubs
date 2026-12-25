/**
 * Moving one plan action to another date: when it may be saved, what the
 * person reads when it can't, and what the preview shows. Pure, except that
 * `keepMove` calls the load and save it is given. Days are YYYY-MM-DD.
 */

import { dayOf, planPayload } from "./plan-editor";
import { dayLabel } from "./plan-timeline";

const FAILED = "It wasn't saved. Try again.";
const utc = (day) => Date.parse(`${day}T00:00:00Z`);

/** The goals with one action on another day. */
export const withDue = (goals, actionId, due) =>
  goals.map((g) => (g.actions.some((a) => a.id === actionId) ? { ...g, actions: g.actions.map((a) => (a.id === actionId ? { ...a, due } : a)) } : g));

/** The action in the plan, with its goal, or null. */
export function findAction(goals, actionId) {
  for (const goal of goals ?? []) {
    const action = goal.actions.find((a) => a.id === actionId);
    if (action) return { goal, action };
  }
  return null;
}

/**
 * The latest plan with that one date changed, or why it can't be: `gone`,
 * `done`, or `changed` when it is no longer on the date it was moved from.
 */
export function applyMove(page, { actionId, from, to }) {
  const action = page?.status === "active" ? findAction(page.goals, actionId)?.action : null;
  if (!action) return { ok: false, reason: "gone", due: null };
  const due = action.due ?? null;
  if (action.done) return { ok: false, reason: "done", due };
  if (due !== (from ?? null)) return { ok: false, reason: "changed", due };
  return { ok: true, goals: withDue(page.goals, actionId, to), baseVersion: page.version };
}

function refusal({ reason, due }) {
  if (reason === "done") return "This action is already done, so I left it.";
  if (reason === "gone") return "This action isn't in your plan any more.";
  return due
    ? `Your plan changed since I looked. This action is now due ${dayLabel(due, dayOf())}.`
    : "Your plan changed since I looked. This action has no date now.";
}

/**
 * Save the move on top of the latest plan. `load` and `save` answer like
 * lib/api-client: `{ ok, data }` or `{ ok: false, error }`.
 */
export async function keepMove(move, { load, save }) {
  const latest = await load();
  if (!latest.ok) return { status: "failed", line: FAILED };
  const next = applyMove(latest.data, move);
  if (!next.ok) return { status: "changed", reason: next.reason, due: next.due, line: refusal(next) };
  const saved = await save(planPayload(next.goals), next.baseVersion);
  if (saved.ok) return { status: "kept", saved: saved.data };
  if (saved.error?.code !== "plan_changed") return { status: "failed", line: FAILED };
  // Someone saved between the two calls. Read once more to say what is true now.
  const now = await load();
  const again = now.ok ? applyMove(now.data, move) : null;
  if (again && !again.ok) return { status: "changed", reason: again.reason, due: again.due, line: refusal(again) };
  return { status: "changed", line: "Your plan changed since I looked, so nothing was saved. Ask me again to move this action." };
}

/** What the person reads when a date they picked on a card wasn't saved. */
export function notMovedLine({ status, reason, due = null }, today) {
  if (status === "failed") return "Couldn't save the new date. Try again.";
  if (reason === "done") return "This action was marked done somewhere else, so its date stays.";
  if (reason === "gone") return "This action isn't in your plan any more.";
  if (reason === "changed") {
    return due ? `This action was moved somewhere else. It is now due ${dayLabel(due, today)}.` : "This action's date was removed somewhere else.";
  }
  return "Your plan was changed somewhere else, so nothing was saved. Try again.";
}

export const movedLine = (from, today) => (from ? `Moved from ${dayLabel(from, today)}` : "Had no date");

/**
 * Up to three days of the plan around an action: the one it is on, the one
 * suggested, and the nearest others with something left to do.
 */
export function pieceDates(goals, { actionId, to = null }) {
  const own = findAction(goals, actionId)?.action.due ?? null;
  const open = goals.flatMap((g) => g.actions).filter((a) => a.due && !a.done && a.id !== actionId);
  const shown = [...new Set([own, to].filter(Boolean))];
  const near = to ?? own;
  const distance = (day) => (near ? Math.abs(utc(day) - utc(near)) : utc(day));
  const others = [...new Set(open.map((a) => a.due))].filter((d) => !shown.includes(d)).sort((a, b) => distance(a) - distance(b) || (a < b ? -1 : 1));
  const days = [...shown, ...others.slice(0, 3 - shown.length)].sort();
  const moved = findAction(goals, actionId)?.action;
  return days.map((day) => ({
    day,
    actions: [
      ...(moved && day === near ? [{ id: moved.id, title: moved.title, moving: Boolean(to) }] : []),
      ...open.filter((a) => a.due === day).map((a) => ({ id: a.id, title: a.title, moving: false })),
    ],
  }));
}

/** The plan with a waiting suggestion on it, for a page that shows the whole plan. */
export const withMove = (goals, suggestion) => (suggestion ? withDue(goals, suggestion.actionId, suggestion.to) : goals);
