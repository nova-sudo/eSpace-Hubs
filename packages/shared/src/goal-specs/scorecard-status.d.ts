import type { GoalStatusResult, LoggedSoFar } from "./goal-status.js";

export interface ScorecardPart {
  label: string;
  /** Read from a connected tool: nothing to log, and no status of its own. */
  auto: boolean;
  entries: Array<{ ts: number }>;
  cycle: unknown;
  status: GoalStatusResult | null;
}

export interface ScorecardStatusResult extends GoalStatusResult {
  logged: LoggedSoFar | null;
  auto: boolean;
  pct: number | null;
  steps: null;
  parts: ScorecardPart[];
}

export declare function isScorecard(spec: unknown): boolean;
/** Where part `index` of a scorecard keeps its entries and locks. */
export declare function scorecardPartId(goalId: string, index: number): string;
export declare function scorecardParts(
  spec: unknown,
  goalId: string,
  read: {
    /** Entries of one part, by its id. */
    readEntries: (partId: string) => Array<{ ts: number }> | null | undefined;
    lockedKeysFor?: (partId: string) => Set<string> | undefined;
    now?: number;
  },
): ScorecardPart[];
export declare function scorecardStatus(
  parts: ScorecardPart[],
  facts?: { tier?: string | null },
): ScorecardStatusResult;
export declare function scorecardMeasured(spec: unknown): string;
