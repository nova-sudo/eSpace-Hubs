/**
 * The plan editor's rules: which tiers can be chosen, what a redraft keeps,
 * and what a save sends. Pure.
 *
 * An action in the editor is `{ key, id?, title, due, done }`: `key` is its
 * id, or a local one until it is saved; `due` is "" when it has no date.
 */

export const LIMITS = { actions: 20, title: 300 };

/** The user's own calendar day, as YYYY-MM-DD. */
export function dayOf(date = new Date()) {
  const two = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/** One row per goal that can be planned: planned goals first, then the rest. */
export function targetRows({ goals, candidates }) {
  const above = new Map(candidates.map((c) => [c.goalId, c]));
  const planned = goals.map((g) => {
    const c = above.get(g.goalId);
    const options = c?.targets ?? [];
    // Once a goal reaches its planned tier, that tier is no longer above it.
    const kept = options.some((o) => o.tier === g.tier) ? [] : [{ tier: g.tier, criterion: null }];
    return { goalId: g.goalId, title: g.title, current: c?.current, options: [...kept, ...options] };
  });
  const inPlan = new Set(goals.map((g) => g.goalId));
  return [
    ...planned,
    ...candidates.filter((c) => !inPlan.has(c.goalId)).map((c) => ({ goalId: c.goalId, title: c.title, current: c.current, options: c.targets })),
  ];
}

/** Tier chosen per goal; a goal that is missing or null is left out. */
export const startChoices = (goals) => Object.fromEntries(goals.map((g) => [g.goalId, g.tier]));

export const editorGoals = (goals) =>
  goals.map((g) => ({ ...g, actions: g.actions.map((a) => ({ key: a.id, id: a.id, title: a.title, due: a.due ?? "", done: a.done })) }));

const chosen = (choices) => Object.entries(choices).filter(([, tier]) => tier);

/** Chosen goals that need new actions: new ones, and ones with another tier. */
export function goalsToDraft(choices, goals) {
  const now = startChoices(goals);
  return chosen(choices).filter(([id, tier]) => now[id] !== tier).map(([goalId, tier]) => ({ goalId, tier }));
}

/** Goals after a redraft. One whose tier is unchanged keeps what is on screen. */
export function applyDraft(choices, goals, drafted) {
  const fresh = new Map(editorGoals(drafted).map((g) => [g.goalId, g]));
  const have = new Map(goals.map((g) => [g.goalId, g]));
  const order = [...goals.map((g) => g.goalId), ...drafted.map((g) => g.goalId).filter((id) => !have.has(id))];
  return order.filter((id) => choices[id]).map((id) => fresh.get(id) ?? have.get(id));
}

const inGoal = (goals, goalId, change) => goals.map((g) => (g.goalId === goalId ? { ...g, actions: change(g.actions) } : g));

export const addAction = (goals, goalId, key) =>
  inGoal(goals, goalId, (list) => (list.length < LIMITS.actions ? [...list, { key, title: "", due: "", done: false }] : list));
export const updateAction = (goals, goalId, key, patch) =>
  inGoal(goals, goalId, (list) => list.map((a) => (a.key === key ? { ...a, ...patch } : a)));
export const removeAction = (goals, goalId, key) => inGoal(goals, goalId, (list) => list.filter((a) => a.key !== key));

export function titleError(title) {
  const length = title.trim().length;
  if (length === 0) return "Write what needs doing.";
  return length > LIMITS.title ? `Keep it to ${LIMITS.title} characters. This has ${length}.` : null;
}

export const isLate = (action, today) => Boolean(action.due) && !action.done && action.due < today;

/** What a save sends. Ticks are left out, so one made in the chat meanwhile isn't undone. */
export const planPayload = (goals) =>
  goals.filter((g) => g.actions.length > 0).map((g) => ({
    goalId: g.goalId,
    tier: g.tier,
    actions: g.actions.map((a) => ({ ...(a.id ? { id: a.id } : {}), title: a.title.trim(), due: a.due || null })),
  }));
