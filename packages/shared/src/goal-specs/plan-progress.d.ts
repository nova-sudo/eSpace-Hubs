import type { SpecField } from "./types.js";

export declare function fieldsForPeriodKey(
  spec: unknown,
  periodKey: string | null | undefined,
): SpecField[];

/** `entries` oldest first. Empty string when nothing was ever logged. */
export declare function planGradingText(
  spec: unknown,
  entries: Array<{ ts?: number; value?: unknown }>,
  now?: number,
): string;
