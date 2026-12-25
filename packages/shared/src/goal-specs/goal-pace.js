/**
 * Where a reading stands against its numeric target. The second fact about a
 * goal: `goalStatus` says whether its entries are logged, this says whether
 * the number itself will make it. The two are never merged.
 *
 * Pure. `start`, `end` and `now` are ms.
 *
 *   met         the target is reached (or the window ended within its limit)
 *   on_track    not reached yet, but no less than an even pace asks for; or
 *               within a limit that is still running
 *   behind      less than an even pace asks for, or short with no dates given
 *   over_limit  above a limit: more time can't fix it
 *   missed      the window ended short of the target
 *
 * An even pace only makes sense for a number that adds up (sessions, hours,
 * PRs). For a rate or an average leave out `start` and `end`: the reading is
 * then judged as it stands, and never expected to grow.
 */
const REACHED = {
  ">=": (have, need) => have >= need,
  ">": (have, need) => have > need,
  "<=": (have, need) => have <= need,
  "<": (have, need) => have < need,
  "=": (have, need) => have === need,
};

const isNumber = (v) => typeof v === "number" && Number.isFinite(v);

/**
 * @param {{ have:number, target:{op:string, value:number}, start?:number,
 *           end?:number, now?:number }} facts
 * @returns {{ have:number, need:number, expectedByNow:number, verdict:
 *            "met"|"on_track"|"behind"|"over_limit"|"missed" }|null} null
 *          without a numeric target or a reading.
 */
export function goalPace({ have, target, start, end, now = Date.now() } = {}) {
  const need = target?.value;
  const op = target?.op;
  if (!isNumber(have) || !isNumber(need) || !Object.hasOwn(REACHED, op)) return null;

  const dated = isNumber(start) && isNumber(end) && end > start;
  const over = dated ? now >= end : false;
  const ok = REACHED[op](have, need);

  // An exact target that was overshot is over it too.
  if (op === "<=" || op === "<" || (op === "=" && have > need)) {
    const verdict = !ok ? "over_limit" : dated && !over ? "on_track" : "met";
    return { have, need, expectedByNow: need, verdict };
  }

  const share = dated ? Math.min(1, Math.max(0, (now - start) / (end - start))) : 1;
  const even = need * share;
  // Nobody can log a third of a session, so whole targets expect whole steps.
  const expectedByNow = Number.isInteger(need) ? Math.floor(even) : even;
  const verdict = ok ? "met" : over ? "missed" : dated && have >= expectedByNow ? "on_track" : "behind";
  return { have, need, expectedByNow, verdict };
}

const VERDICT_META = Object.freeze({
  met: { label: "Target met", tone: "mint" },
  on_track: { label: "On track", tone: "sky" },
  behind: { label: "Behind target", tone: "lemon" },
  over_limit: { label: "Over the limit", tone: "peach" },
  missed: { label: "Target missed", tone: "peach" },
});

/**
 * A verdict's badge, the same words on the website and in the API's texts.
 * `op`: the target's; `budget`: the limit is a budget being used up, not a
 * rate or an average.
 */
export function paceMeta(verdict, { op = ">=", budget = false } = {}) {
  const meta = VERDICT_META[verdict];
  if (op !== "<=") return { ...meta };
  return { ...meta, label: verdict !== "over_limit" ? "Within target" : budget ? "Over the limit" : "Above target" };
}
