/**
 * Goal weights are written in one of two ways, and both are right:
 * the goals under each objective share out its 100%, or every goal
 * carries its share of the whole plan and all of them add up to 100.
 * The website's goals editor and the MCP plan check both read this.
 */

/** Total weightage, rounded so 33.3 × 3 style floats compare cleanly. */
export function sumWeights(items) {
  return Math.round((items ?? []).reduce((n, x) => n + (Number(x?.weightage) || 0), 0) * 100) / 100;
}

/** True when the goals of the whole plan, not of each objective, add up to 100. */
export function weighsWholePlan(l1s) {
  return sumWeights((l1s ?? []).flatMap((l1) => l1?.l2s ?? [])) === 100;
}

/**
 * What the goals under one objective add up to when that is wrong, else
 * null. Zero is fine: nobody weighs them.
 */
export function goalWeightsOff(l1, l1s) {
  const sum = sumWeights(l1?.l2s);
  return sum === 0 || sum === 100 || weighsWholePlan(l1s) ? null : sum;
}
