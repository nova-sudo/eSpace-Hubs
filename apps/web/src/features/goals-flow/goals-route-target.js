/** Reads what an address on `/goals` asks for, on a hub with the goals map. */

const VIEWS = new Set(["timeline", "board"]);
/** Views that live elsewhere there: the map is the hub's home, focus a goal's own page. */
const HOME = new Set(["map", "focus"]);

/** `{ goalId }`, `{ owed: true }`, `{ home: true }` or `{ view }`: the board unless one is named. */
export function goalsRouteTarget(params) {
  const goalId = params?.get("goal");
  if (goalId) return { goalId };
  if (params?.get("from") === "checkin") return { owed: true };
  const view = params?.get("view");
  if (HOME.has(view)) return { home: true };
  return { view: VIEWS.has(view) ? view : "board" };
}
