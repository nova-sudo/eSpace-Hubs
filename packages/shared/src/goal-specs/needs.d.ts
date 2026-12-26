export type GoalNeedKind = "environments" | "runbook" | "labels" | "job" | "repo" | "answer";
export interface GoalNeed {
  kind: GoalNeedKind;
  text: string;
  /** There is no number at all without it. */
  blocking: boolean;
  fix: "settings" | "answers";
  /** Which part of a scorecard. */
  part?: number;
  environment?: string;
  questionId?: string;
}
export declare function goalNeeds(spec: unknown, facts?: { answers?: Record<string, unknown> | null }): GoalNeed[];

export interface HandLoggedPart {
  index: number;
  /** The goal id its entries are kept under. */
  id: string;
  label: string;
  component: Record<string, unknown>;
}
export declare function handLoggedParts(spec: unknown, goalId: string): HandLoggedPart[];

export type ClaimKind = "part" | "explanation" | "defect";
export type ClaimStatus = "pending" | "confirmed" | "declined";
export declare const CLAIM_KINDS: readonly ClaimKind[];
export declare const CLAIM_STATUSES: readonly ClaimStatus[];
export declare const CLAIM_TEXT_MAX: number;
export interface ClaimPart {
  id: string;
  label: string;
  ask: string;
}
export interface ClaimFacts {
  kind: ClaimKind;
  subject: string;
  subjectLabel: string;
  text: string;
  period: string;
  status: ClaimStatus;
  decision?: { byName?: string | null } | null;
}
export declare function claimParts(spec: unknown): ClaimPart[];
export declare function canExplain(spec: unknown): boolean;
export declare function canDisputeDefects(spec: unknown): boolean;
export declare function claimPeriod(ts: number | string | Date): string;
export declare function isCurrentClaim(claim: Pick<ClaimFacts, "kind" | "period">, now?: number): boolean;
/** What a disputed defect is known by: its fix's pull request address, tidied. */
export declare function defectKey(raw: unknown): string;
export declare function clearedDefects(claims: ReadonlyArray<Pick<ClaimFacts, "kind" | "status" | "subject">> | null | undefined): Set<string>;
export declare function claimInWords(claim: ClaimFacts): string;
