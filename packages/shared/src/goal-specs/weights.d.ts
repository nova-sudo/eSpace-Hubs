type Weighted = { weightage?: number | string | null };

/** Total weightage, rounded to two decimals. */
export declare function sumWeights(items: readonly Weighted[] | null | undefined): number;

/** True when the goals of the whole plan, not of each objective, add up to 100. */
export declare function weighsWholePlan(l1s: ReadonlyArray<{ l2s?: readonly Weighted[] }>): boolean;

/** What the goals under one objective add up to when that is wrong, else null. */
export declare function goalWeightsOff(
  l1: { l2s?: readonly Weighted[] },
  l1s: ReadonlyArray<{ l2s?: readonly Weighted[] }>,
): number | null;
