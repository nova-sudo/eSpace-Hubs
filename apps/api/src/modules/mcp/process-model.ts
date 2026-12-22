/**
 * The shape of a guided process, shared by the server (processes.ts) and
 * its card (cards/views/process.tsx). Browser-safe: types and constants only.
 */

import type { GoalTier } from "../../db/types.js";

export const PROCESS_IDS = ["connect", "goals", "evidence", "plan"] as const;
export type ProcessId = (typeof PROCESS_IDS)[number];

export const STEP_IDS = {
  connect: ["choose", "sign_in", "check"],
  goals: ["add", "review", "trackers", "questions"],
  evidence: ["log", "pick", "match", "impact"],
  plan: ["targets", "actions", "work"],
} as const satisfies Record<ProcessId, readonly string[]>;
export type StepId = (typeof STEP_IDS)[ProcessId][number];

export const TOOL_IDS = ["github", "gitlab", "jira", "jenkins"] as const;
export type ToolId = (typeof TOOL_IDS)[number];

export interface ProcessStep {
  id: StepId;
  title: string;
  /** "now" is the first step that is neither done nor skipped. */
  state: "done" | "now" | "later" | "skipped";
  /** Where the step stands, in a few words. */
  note: string | null;
  /** For assistants in apps that can't show the card: what to do here. */
  how: string;
}

export interface ProcessSummary {
  id: ProcessId;
  title: string;
  about: string;
  /** Steps done or skipped. */
  done: number;
  total: number;
  /** The title of the step to do now; null when finished. */
  now: string | null;
}

/** One tool the user can connect, and how its connection is doing. */
export interface ToolStatus {
  id: ToolId;
  label: string;
  /** What eSpace Hubs measures with it. */
  gives: string;
  chosen: boolean;
  connected: boolean;
  /** The account it is connected as, when known. */
  account: string | null;
  /** null = connected but never tested. */
  works: boolean | null;
  problem: string | null;
}

export interface EvidenceRow {
  id: string;
  ref: string;
  title: string;
  date: string;
  impact: string;
  /** undefined = not matched yet; empty = supports no goal. */
  goalIds?: string[];
}

export interface PlanAction {
  id: string;
  title: string;
  /** YYYY-MM-DD */
  due: string | null;
  done: boolean;
}

export interface PlanGoal {
  goalId: string;
  title: string;
  tier: GoalTier;
  actions: PlanAction[];
}

/** A goal the completion plan can aim higher on. */
export interface PlanCandidate {
  goalId: string;
  title: string;
  dueDate: string | null;
  current: GoalTier | null;
  /** Tiers above the current one, with what each takes. */
  targets: Array<{ tier: GoalTier; criterion: string | null }>;
}

export interface ProcessDetail extends ProcessSummary {
  steps: ProcessStep[];
  /** The process that makes sense after this one. */
  then: { id: ProcessId; title: string } | null;
  /** Worth knowing, but nothing to do about it here. */
  notes: string[];
  connect?: { settingsUrl: string; tools: ToolStatus[] };
  goals?: { objectives: number; goals: number; questions: string[] };
  evidence?: { items: EvidenceRow[]; goals: Array<{ id: string; title: string }> };
  plan?: { status: "none" | "draft" | "active"; goals: PlanGoal[]; candidates: PlanCandidate[] };
}

export interface ProcessResult {
  heading: string;
  /** null = the list of processes. */
  process: ProcessDetail | null;
  processes: ProcessSummary[];
}
