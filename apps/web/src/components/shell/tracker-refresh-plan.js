/** Which goals' readings and grades are worked out again in the background, as plain decisions. */

/** What a goal's reading and grade depend on, as one short text: its tracker and what was logged. */
export function goalSignature(spec, entries) {
  const text = JSON.stringify([spec, entries.length, entries.at(-1)?.ts ?? null]);
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) hash = (hash * 31 + text.charCodeAt(i)) | 0;
  return hash.toString(36);
}

/**
 * Every goal once a day, and after that only the ones that changed since.
 * `seen` is `{ day, goals: { [goalId]: signature } }` from the last time.
 */
export function goalsToRefresh({ items, day, seen }) {
  if (seen?.day !== day) return items;
  return items.filter((it) => seen.goals?.[it.goal.id] !== it.signature);
}

export function markRefreshed({ items, day, seen }) {
  const before = seen?.day === day ? seen.goals : {};
  return { day, goals: { ...before, ...Object.fromEntries(items.map((it) => [it.goal.id, it.signature])) } };
}
