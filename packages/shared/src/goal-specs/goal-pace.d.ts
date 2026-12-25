export type GoalPaceVerdict = "met" | "on_track" | "behind" | "over_limit" | "missed";

export interface GoalPace {
  have: number;
  need: number;
  /** What an even pace asks for by now. For a limit, the limit itself. */
  expectedByNow: number;
  verdict: GoalPaceVerdict;
}

/** Null without a numeric target or a reading. `start`, `end`, `now` are ms. */
export declare function goalPace(facts: {
  have: number | null | undefined;
  target: { op: string; value: number } | null | undefined;
  /** Leave the dates out for a rate or an average: it isn't expected to grow. */
  start?: number | null;
  end?: number | null;
  now?: number;
}): GoalPace | null;

/** A verdict's label and tint, the same on the website and in the API's texts. */
export declare function paceMeta(
  verdict: GoalPaceVerdict,
  facts?: { op?: string; budget?: boolean },
): { label: string; tone: "mint" | "sky" | "lemon" | "peach" };
