export type PaceEvery = "week" | "month";
export interface PaceLevel { name: string; value: number }
export const PACE_DAYS: Readonly<Record<PaceEvery, number>>;
export function pacesLeft(a: { now: number; end: number; every: PaceEvery }): number;
export function landsAt(a: { have: number; per: number; now: number; end: number; every: PaceEvery }): number;
export function paceNeeded(a: { have: number; need: number; now: number; end: number; every: PaceEvery }): number | null;
export function paceSoFar(a: { have: number; start: number; now: number; every: PaceEvery }): number;
export function levelReached<L extends PaceLevel>(total: number, levels: readonly L[], limit?: boolean): L | null;
