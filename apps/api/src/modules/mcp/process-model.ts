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

/**
 * What the assistant is asked when the user picks "Get them from Zoho". It
 * uses the browser the user is already signed in to; there is no Zoho
 * integration and no password ever goes through the chat.
 */
export const FROM_ZOHO = [
  "Get my goals from Zoho People into eSpace Hubs, using the browser where I'm signed in to Zoho.",
  "1. If you can't use my browser yet, ask me for access and tell me how to turn it on in this app. If this app can't do that, ask me to attach the L1 View and L2 View exports from Zoho People, Performance.",
  "2. In my browser, open Zoho People, Performance, and read my objectives (L1) and the goals under each (L2): code, title, description, weight, priority, start and due date. Only read: don't change anything in Zoho. If I'm signed out, I'll sign in myself. Never ask for my password.",
  "3. Show me what you found, and say what you couldn't read. Don't guess missing weights or dates.",
  "4. Call list_goals. If I have no goals, load them with import_goals once I agree. If I already have some, ask whether to add only the missing ones (create_goal) or replace them all (import_goals, which archives the old ones).",
  "5. If one is my personal development plan, ask me to attach the plan document: its tracker is built from it.",
  "Then open the goals process again.",
].join("\n");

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
