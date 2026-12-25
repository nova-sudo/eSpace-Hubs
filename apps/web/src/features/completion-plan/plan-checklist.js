/**
 * The saved plan as a checklist: what is late, due this week, later,
 * undated and done, across every goal. Days are the user's own
 * (`dayOf` in plan-editor.js), as YYYY-MM-DD. Pure.
 */

const GROUPS = [
  ["late", "Late"],
  ["week", "This week"],
  ["later", "Later"],
  ["none", "No date"],
  ["done", "Done"],
];

/** The Saturday that ends `today`'s week. Weeks start on Sunday, as everywhere in the app. */
export function weekEnd(today) {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 6 - d.getUTCDay());
  return d.toISOString().slice(0, 10);
}

/** Groups that have actions, each soonest first, with undated ones last. */
export function groupActions(goals, today) {
  const end = weekEnd(today);
  const groupOf = (a) => {
    if (a.done) return "done";
    if (!a.due) return "none";
    if (a.due < today) return "late";
    return a.due <= end ? "week" : "later";
  };
  const all = goals.flatMap((g) => g.actions.map((a) => ({ ...a, goal: g.title, goalId: g.goalId, tier: g.tier, group: groupOf(a) })));
  const day = (a) => a.due ?? "9999-12-31";
  all.sort((a, b) => (day(a) < day(b) ? -1 : day(a) > day(b) ? 1 : 0));
  return GROUPS.map(([key, label]) => ({ key, label, actions: all.filter((a) => a.group === key) })).filter((g) => g.actions.length > 0);
}

/** The plan with ticks that are still being saved: `{ [actionId]: done }`. */
export function withTicks(goals, ticks) {
  if (Object.keys(ticks).length === 0) return goals;
  return goals.map((g) => ({ ...g, actions: g.actions.map((a) => (a.id in ticks ? { ...a, done: ticks[a.id] } : a)) }));
}

/** A ticked row moves to another group, so keyboard focus needs a new row. */
export function focusAfterTick(ids, id) {
  const i = ids.indexOf(id);
  return ids[i + 1] ?? ids[i - 1] ?? null;
}
