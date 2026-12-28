/** Reads what an old address on `/goals` asks for, on a hub whose home is the goals map. */

/** `{ goalId }`, `{ owed: true }` or `{ home: true }`. */
export function goalsRouteTarget(params) {
  const goalId = params?.get("goal");
  if (goalId) return { goalId };
  if (params?.get("from") === "checkin") return { owed: true };
  return { home: true };
}
