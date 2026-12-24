/** Reads what an address on `/goals` asks for, on a hub with the goals map. */

const VIEWS = new Set(["timeline", "board"]);

/** `{ view }`, `{ goalId }`, `{ owed: true }`, or `{}` for the map itself. */
export function goalsRouteTarget(params) {
  const goalId = params?.get("goal");
  if (goalId) return { goalId };
  if (params?.get("from") === "checkin") return { owed: true };
  const view = params?.get("view");
  return VIEWS.has(view) ? { view } : {};
}
