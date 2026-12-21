/**
 * What a "keep it under N" number can say when some of its data is missing.
 *
 * Unread data can only push such a number up, so a miss already seen is a miss,
 * but a pass is not proven. Then there is no score and `incomplete` tells the
 * grader to wait instead of rewarding a gap.
 *
 * @param value     the number so far, null when nothing was counted
 * @param target    the goal's own limit, `{ op: "<=", value }`
 * @param loosest   the limit of the lowest tier, when the goal has a ladder
 * @param gaps      why the number may be too low, in words; empty when it is whole
 */
export function lowerIsBetterVerdict({ value, target, loosest, gaps = [] }) {
  const limit = target?.op === "<=" ? target.value : null;
  const meets = value == null || !Number.isFinite(limit) ? null : value <= limit;
  if (gaps.length === 0) return { meets, score: value ?? null, incomplete: false };
  const bar = Math.max(...[limit, loosest].filter(Number.isFinite));
  const missed = value != null && Number.isFinite(bar) && value > bar;
  return { meets: meets === false ? false : null, score: missed ? value : null, incomplete: !missed };
}
