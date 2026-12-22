/**
 * The AI agents behind the phase 3 MCP tools, as one swappable object:
 * the goal classifier (analyze_goals), the tier grader (grade_goal_tier)
 * and the PR grader (grade_pr). Production wires the app's own agents in
 * agents-ai.ts; tests hand `createMcpServer` a stub, so no model is called.
 *
 * Every agent call costs a model request, so calls are metered per token
 * by `AgentBudget` on top of the endpoint's request limits.
 */

import { HttpError } from "../../middleware/error-handler.js";
import type { ObjectId } from "mongodb";
import type { GoalTierVerdictBody } from "../../db/types.js";

export interface ClassifyGoalInput {
  id: string;
  title: string;
  description?: string;
  parentL1Title?: string;
  kind: "L1" | "L2";
  contextAnswers?: Array<{ prompt: string; answer: string }>;
}

export type ClassifyOutcome =
  | { goalId: string; spec: Record<string, unknown> }
  | { goalId: string; error: string };

export interface TierLadder {
  notAchieved: string | null;
  achieved: string | null;
  overAchieved: string | null;
  roleModel: string | null;
}

export interface PrForGrading {
  id: string | number;
  title: string;
  body: string;
  comments: Array<{ user?: string; body: string }>;
}

export interface ComposeTrackerInput {
  goalId: string;
  goalTitle: string;
  /** What the user wants tracked, in their words. */
  description: string;
  /** Text of a plan document (already extracted), when there is one. */
  documentText?: string;
}

export interface ComposeTrackerOutcome {
  spec: Record<string, unknown>;
  /** The agent fell back to the default fields. */
  seeded: boolean;
  /** Parts of the description or document the tracker could not carry. */
  unrepresented: string[];
}

export interface PlanDocument {
  text: string;
  /** Cut at the longest text the composer takes. */
  truncated: boolean;
  /** Things to check: a skipped sheet, a dropped table. */
  warnings: string[];
}

export interface McpAgents {
  classify(goals: ClassifyGoalInput[]): Promise<ClassifyOutcome[]>;
  /** The "Build my own" composer: a COMPOSED tracker from a description. */
  compose(
    owner: { orgId: ObjectId; userId: ObjectId },
    input: ComposeTrackerInput,
  ): Promise<ComposeTrackerOutcome>;
  /** The text of an uploaded plan document. Nothing is stored. */
  readDocument(file: { bytes: Buffer; filename: string }): Promise<PlanDocument>;
  gradeTier(input: { goalTitle: string; tiers: TierLadder; currentData: string }): Promise<{
    verdict: GoalTierVerdictBody;
    model: string | null;
  }>;
  gradePr(pr: PrForGrading, rubric: string[]): Promise<{
    verdict: { pass: boolean; reasoning: string; violations: string[] };
    model: string | null;
  }>;
}

/**
 * A per-token sliding window over agent calls. In process memory, like the
 * app's other limiters: a restart or a second instance resets it, which is
 * fine for a cost guard measured in an hour.
 */
export class AgentBudget {
  private readonly calls = new Map<string, number[]>();

  constructor(
    private readonly max = 30,
    private readonly windowMs = 60 * 60 * 1000,
    private readonly what = "AI analysis",
  ) {}

  /** Spend `cost` calls for `key`, or throw 429 when the hour is used up. */
  spend(key: string, cost = 1, now = Date.now()): void {
    const since = now - this.windowMs;
    const recent = (this.calls.get(key) ?? []).filter((t) => t > since);
    if (recent.length + cost > this.max) {
      this.calls.set(key, recent);
      throw new HttpError(
        429,
        "rate_limited",
        `${this.what} is limited to ${this.max} calls an hour for each token. Try again later.`,
      );
    }
    for (let i = 0; i < cost; i += 1) recent.push(now);
    this.calls.set(key, recent);
  }
}
