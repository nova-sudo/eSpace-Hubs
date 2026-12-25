/**
 * A scorecard's status, from its parts. Pure: the one copy, read by the web
 * pages and by the API's goal health (the manager board and the assistant).
 *
 * Nothing is ever logged on the scorecard's own goal id: each part that is
 * logged by hand keeps its entries under `<goalId>::sc<index>`. Reading the
 * goal's own (empty) entries is how a card came to say "nothing logged" beside
 * a 70% score.
 */

import { goalStatus, GOAL_STATUS, loggedSoFar, STATUS_META } from "./goal-status.js";
import { isSingleRecordWidget, SPEC_KINDS, SPEC_KIND_META, SPEC_VARIANTS } from "./types.js";
import { buildCycleWindows, specTrackingStart } from "./windows.js";

export const isScorecard = (spec) => spec?.widget === SPEC_KINDS.SCORECARD;

/** Where part `index` keeps its entries and locks. */
export const scorecardPartId = (goalId, index) => `${goalId}::sc${index}`;

const EXCEEDING = new Set(["over_achieved", "role_model"]);

/**
 * @returns {Array<{ label, auto:boolean, entries:Array, cycle, status }>}
 *          `status` is the shared `goalStatus` of a part logged by hand
 */
export function scorecardParts(spec, goalId, { readEntries, lockedKeysFor, now = Date.now() }) {
  return (spec?.scorecard?.components || []).map((c, i) => {
    const label = c.label?.trim() || SPEC_KIND_META[c.widget]?.label || `Part ${i + 1}`;
    if (SPEC_KIND_META[c.widget]?.variant === SPEC_VARIANTS.AUTO) return { label, auto: true, entries: [], cycle: null, status: null };
    const id = scorecardPartId(goalId, i);
    const entries = readEntries(id) || [];
    const cadence = isSingleRecordWidget(c.widget) ? null : c.manual?.cadence;
    const trackingStart = specTrackingStart(spec) ?? undefined;
    const lockedKeys = lockedKeysFor?.(id);
    const cycle = buildCycleWindows({ entries, cadence, now, trackingStart, lockedKeys });
    return { label, auto: false, entries, cycle, status: goalStatus({ hasTracker: true, cycle, hasData: entries.length > 0, cadence }) };
  });
}

/**
 * The scorecard's own status: a shared `goalStatus` result with `parts`, the
 * check-ins of its parts added up in `logged`, and `pct` like `withLogged`.
 */
export function scorecardStatus(parts, { tier = null } = {}) {
  const mine = parts.filter((p) => !p.auto);
  if (mine.length === 0) {
    return { ...goalStatus({ hasTracker: true, auto: true, tier }), auto: true, pct: null, steps: null, parts };
  }
  const logged = mine
    .map((p) => loggedSoFar(p.cycle))
    .filter(Boolean)
    .reduce((sum, l) => ({ done: sum.done + l.done, due: sum.due + l.due, owed: sum.owed + l.owed }), { done: 0, due: 0, owed: 0 });
  const make = (status, reason = null, quiet = 0) => ({
    status,
    ...STATUS_META[status],
    reason,
    quiet,
    logged,
    auto: false,
    pct: logged.due > 0 ? Math.round((logged.done / logged.due) * 100) : null,
    steps: null,
    parts,
  });
  if (EXCEEDING.has(tier)) return make(GOAL_STATUS.EXCEEDING);
  const late = mine.filter((p) => p.status.status === GOAL_STATUS.BEHIND);
  if (late.length > 0) return make(GOAL_STATUS.BEHIND, `${late[0].label}: ${late[0].status.reason}`, late[0].status.quiet);
  if (tier === "not_achieved") return make(GOAL_STATUS.BEHIND, "Graded Not achieved");
  const empty = mine.filter((p) => p.entries.length === 0);
  if (empty.length === mine.length) return make(GOAL_STATUS.NOT_LOGGED);
  return make(GOAL_STATUS.ON_PACE, empty.length > 0 ? `${empty[0].label} has nothing logged yet` : null);
}

/** "2 parts are logged by you, 1 is read from your connected tools." */
export function scorecardMeasured(spec) {
  const comps = spec?.scorecard?.components || [];
  const auto = comps.filter((c) => SPEC_KIND_META[c.widget]?.variant === SPEC_VARIANTS.AUTO).length;
  const mine = comps.length - auto;
  if (comps.length === 0) return "Adds up other readings.";
  if (mine === 0) return "Adds up readings from your connected tools. You don't log anything.";
  if (auto === 0) return `Adds up ${mine === 1 ? "one part" : `${mine} parts`} you log yourself.`;
  return `Adds up ${comps.length} parts: you log ${mine}, ${auto === 1 ? "one comes" : `${auto} come`} from your connected tools.`;
}
