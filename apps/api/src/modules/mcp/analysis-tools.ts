/**
 * Phase 3 MCP tools: analysis over the user's own data (gap to next tier,
 * plan check, progress report, cycle comparison), the app's AI agents
 * (goal classifier, tier grader, PR grader) and two guided prompts.
 *
 * The agent tools never save: a classifier suggestion is applied on the
 * Goals page, and a tier grade here is a preview that leaves the stored
 * verdict (and the web app's grading cache) alone.
 */

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { GOAL_STATUS } from "@espace-devhub/shared/goal-specs";
import { HttpError } from "../../middleware/error-handler.js";
import { projectSpec } from "../manager/goal-detail.js";
import { readingSource, specVariant } from "../manager/goal-health.js";
import type { AgentBudget, ClassifyGoalInput, McpAgents } from "./agents.js";
import {
  checkGoalPlan,
  closestText,
  closestToNextTier,
  compareCycles,
  gapText,
  gapToNextTier,
  planDataSummary,
  progressReport,
  tierDataSummary,
  tierLadderFor,
} from "./analysis.js";
import { cardMeta } from "./cards.js";
import type { McpData } from "./data.js";
import { compareGoals, compareText } from "./compare.js";
import { targetStanding, targetStandings } from "./standing.js";
import { savedReadings } from "./timeline.js";
import { goalHealthView } from "./views.js";
import type { McpPrincipal } from "./tokens.js";

type Run = <A, R = unknown>(tool: string, body: (args: A) => Promise<R>, text?: (result: R) => string) => (args: A) => Promise<CallToolResult>;

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const;
/** Reads only, but sends the goal's text to the configured AI provider. */
const AI_READ = { readOnlyHint: true, destructiveHint: false, openWorldHint: true } as const;

const MAX_ANALYZE = 10;
/** Three years of weeks, as the goal tools read (server.ts). */
const READING_WEEKS = 160;
/** A goal's entries read for one plan grade; the same cap as get_period. */
const ENTRY_LIMIT = 500;

export function registerAnalysisTools(
  server: McpServer,
  principal: McpPrincipal,
  data: McpData,
  run: Run,
  now: () => Date,
): void {
  /** Extra detail: a failed read only leaves it out. */
  const readSnapshots = () => data.listSnapshots(principal, READING_WEEKS).catch(() => []);

  server.registerTool(
    "gap_to_next_tier",
    {
      title: "Gap to next tier",
      description:
        "What the next tier takes. With a goal_id: that goal's current tier (manager grade over AI grade), its full tier ladder, and its number against the target and the next tier. " +
        "Without one: every goal at once, closest to its next tier first. Use that for \"which of my goals are closest\"; don't call this once per goal.",
      inputSchema: { goal_id: z.string().min(1).max(200).optional().describe("Omit to rank every goal.") },
      annotations: READ_ONLY,
      _meta: cardMeta("tier-gap"),
    },
    run("gap_to_next_tier", async ({ goal_id }: { goal_id?: string }) => {
      const [snapshots, tree] = await Promise.all([readSnapshots(), data.goalTree(principal)]);
      const goals = [...tree.l1s, ...tree.assigned].flatMap((l1) => l1.l2s ?? []);
      const gapOf = async (id: string) => {
        const [detail, spec] = await Promise.all([data.goalDetail(principal, id), data.goalSpec(principal, id)]);
        const saved = savedReadings(id, readingSource(spec, specVariant(spec)), snapshots);
        const entries = saved ? [] : await data.goalInputs(principal, id, ENTRY_LIMIT);
        const dueDate = goals.find((g) => g.id === id)?.dueDate || null;
        return gapToNextTier(detail, saved, { spec, pace: targetStanding({ spec, entries, saved, dueDate, now: now().getTime() }) });
      };
      if (goal_id) return gapOf(goal_id);
      return closestToNextTier(await Promise.all(goals.map((g) => gapOf(g.id))));
    }, (r) => ("goals" in r ? closestText(r) : gapText(r))),
  );

  server.registerTool(
    "compare_goals",
    {
      title: "Compare goals",
      description:
        "Two to four of the user's goals side by side: each one's value, target, pace, periods logged, days left and tier. Goals that count different things are compared by pace and tier only.",
      inputSchema: { goal_ids: z.array(z.string().min(1).max(200)).min(2).max(4).describe("Ids from list_goals or goal_health.") },
      annotations: READ_ONLY,
      _meta: cardMeta("compare-goals"),
    },
    run("compare_goals", async ({ goal_ids }: { goal_ids: string[] }) => {
      const [health, tree, snapshots] = await Promise.all([data.goalHealth(principal), data.goalTree(principal), readSnapshots()]);
      const ids = [...new Set(goal_ids)];
      if (ids.length < 2) throw new HttpError(400, "validation_error", "Name at least two different goals.");
      const own = new Set([...tree.l1s, ...tree.assigned].flatMap((l1) => l1.l2s ?? []).map((g) => g.id));
      const unknown = ids.filter((id) => !own.has(id));
      if (unknown.length > 0) throw new HttpError(404, "not_found", `Not one of the user's goals: ${unknown.join(", ")}. Use list_goals to find the ids.`);
      const targets = await targetStandings(data, principal, tree, snapshots, now(), new Set(ids));
      return compareGoals(ids, goalHealthView(health, tree, snapshots, now(), targets));
    }, compareText),
  );

  server.registerTool(
    "check_goal_plan",
    {
      title: "Check goal plan",
      description:
        "Check the goal plan for problems: weights that don't add up to 100, missing, inverted or past due dates, goals without a tracker, and goals with no description or rubric. Issues are sorted fix, then check, then tip.",
      inputSchema: {},
      annotations: READ_ONLY,
      _meta: cardMeta("plan-check"),
    },
    run("check_goal_plan", async () => {
      const [tree, health] = await Promise.all([data.goalTree(principal), data.goalHealth(principal)]);
      return checkGoalPlan({ tree, health, now: now() });
    }),
  );

  server.registerTool(
    "progress_report",
    {
      title: "Progress report",
      description:
        "Trend over the last N weekly snapshots: change in the headline delivery metrics, and per goal how many weeks were on track, behind target pace or had readings. Goals most often behind come first.",
      inputSchema: {
        weeks: z.number().int().min(2).max(52).default(8).describe("How many recent weeks to cover."),
      },
      annotations: READ_ONLY,
      _meta: cardMeta("progress"),
    },
    run("progress_report", async ({ weeks }: { weeks: number }) => {
      const [snapshots, tree] = await Promise.all([
        data.listSnapshots(principal, weeks),
        data.goalTree(principal),
      ]);
      return progressReport({ snapshots, tree });
    }),
  );

  server.registerTool(
    "compare_cycles",
    {
      title: "Compare cycles",
      description:
        "Compare this cycle with an archived one (the newest by default; ids come from list_past_cycles): goal and tier counts then and now, goals carried over with their tier change, new goals and dropped goals.",
      inputSchema: {
        cycle_id: z.string().max(64).optional().describe("Archived cycle id. Omit for the most recent."),
      },
      annotations: READ_ONLY,
      _meta: cardMeta("compare-cycles"),
    },
    run("compare_cycles", async ({ cycle_id }: { cycle_id?: string }) => {
      const archive = await data.pastCycle(principal, cycle_id ?? null);
      if (!archive) {
        throw new HttpError(
          404,
          "not_found",
          cycle_id ? "No archived cycle with that id." : "There are no archived cycles to compare with yet.",
        );
      }
      const [tree, health] = await Promise.all([data.goalTree(principal), data.goalHealth(principal)]);
      return compareCycles({ archive, tree, health });
    }),
  );
}

export function registerAgentTools(
  server: McpServer,
  principal: McpPrincipal,
  data: McpData,
  agents: McpAgents,
  budget: AgentBudget,
  run: Run,
  now: () => Date,
): void {
  const budgetKey = principal.tokenId.toHexString();

  server.registerTool(
    "analyze_goals",
    {
      title: "Analyze goals",
      description: `Run the eSpace Hubs goal analyst on up to ${MAX_ANALYZE} goals and return the tracker it suggests for each: what to measure, cadence, target and tier criteria. With no goal_ids it analyzes the goals that have no tracker yet. Nothing is saved: to set one up, call preview_tracker and save_tracker for that goal.`,
      inputSchema: {
        goal_ids: z.array(z.string().min(1).max(200)).max(MAX_ANALYZE).optional(),
      },
      annotations: AI_READ,
    },
    run("analyze_goals", async ({ goal_ids }: { goal_ids?: string[] }) => {
      const [tree, health] = await Promise.all([data.goalTree(principal), data.goalHealth(principal)]);
      const parentOf = new Map<string, { l2: { id: string; title: string; description: string; rubric: string }; l1Title: string }>();
      for (const l1 of tree.l1s) for (const l2 of l1.l2s ?? []) parentOf.set(l2.id, { l2, l1Title: l1.title });

      let ids: string[];
      if (goal_ids && goal_ids.length > 0) {
        const unknown = goal_ids.filter((id) => !parentOf.has(id));
        if (unknown.length > 0) {
          throw new HttpError(
            404,
            "not_found",
            `Not one of your own goals: ${unknown.join(", ")}. Shared goals already have the manager's tracker.`,
          );
        }
        ids = [...new Set(goal_ids)];
      } else {
        ids = health.groups
          .flatMap((g) => g.goals)
          .filter((r) => r.status === GOAL_STATUS.UNCLASSIFIED && parentOf.has(r.id))
          .map((r) => r.id)
          .slice(0, MAX_ANALYZE);
        if (ids.length === 0) {
          return { suggestions: [], failed: [], message: "Every goal already has a tracker. Pass goal_ids to re-analyze specific goals." };
        }
      }

      budget.spend(budgetKey, ids.length);
      const goals: ClassifyGoalInput[] = ids.map((id) => {
        const { l2, l1Title } = parentOf.get(id)!;
        const description = [l2.description, l2.rubric].map((s) => (s ?? "").trim()).filter(Boolean).join("\n\n");
        return {
          id,
          title: l2.title,
          ...(description ? { description: description.slice(0, 8_000) } : {}),
          parentL1Title: l1Title,
          kind: "L2",
        };
      });
      const results = await agents.classify(goals);
      const titleOf = (id: string) => parentOf.get(id)?.l2.title ?? null;
      return {
        saved: false,
        suggestions: results
          .filter((r): r is { goalId: string; spec: Record<string, unknown> } => "spec" in r)
          .map((r) => {
            const p = projectSpec(r.spec as Parameters<typeof projectSpec>[0]);
            return {
              goalId: r.goalId,
              title: titleOf(r.goalId),
              tracker: p
                ? {
                    kind: p.kindLabel ?? p.widget,
                    reasoning: p.reasoning,
                    cadence: p.cadence,
                    target: p.target,
                    unit: p.unit,
                    prompt: p.prompt,
                    source: p.source,
                    untrackable: p.untrackable,
                    tiers: p.tiers,
                  }
                : null,
            };
          }),
        failed: results
          .filter((r): r is { goalId: string; error: string } => "error" in r)
          .map((r) => ({ goalId: r.goalId, title: titleOf(r.goalId), error: r.error })),
        message: "Suggestions only. To save one, call preview_tracker (mode \"analyze\") for the goal, show it to the user, then save_tracker.",
      };
    }),
  );

  server.registerTool(
    "grade_goal_tier",
    {
      title: "Grade goal tier",
      description:
        "Ask the eSpace Hubs tier grader which tier one goal is at right now, from its tier criteria and logged data. The result is a preview: it is not saved and does not replace the stored AI or manager grade.",
      inputSchema: { goal_id: z.string().min(1).max(200) },
      annotations: AI_READ,
    },
    run("grade_goal_tier", async ({ goal_id }: { goal_id: string }) => {
      const detail = await data.goalDetail(principal, goal_id);
      const tiers = tierLadderFor(detail);
      if (!Object.values(tiers).some((t) => t && t.trim())) {
        throw new HttpError(
          400,
          "validation_error",
          "This goal has no tier criteria to grade against. Set up its tracker first.",
        );
      }
      const plan = detail.spec?.widget === "COMPOSED" ? await data.goalSpec(principal, goal_id) : null;
      const currentData = plan
        ? planDataSummary(plan, await data.goalInputs(principal, goal_id, ENTRY_LIMIT), now().getTime())
        : tierDataSummary(detail);
      budget.spend(budgetKey);
      const out = await agents.gradeTier({
        goalTitle: detail.goal.title,
        tiers,
        currentData,
      });
      return {
        goal: { id: detail.goal.id, title: detail.goal.title },
        preview: out.verdict,
        model: out.model,
        saved: false,
        storedAiGrade: detail.ai,
        managerGrade: detail.manager,
      };
    }),
  );

  server.registerTool(
    "grade_pr",
    {
      title: "Grade PR",
      description:
        "Grade a pull request against a rubric with the eSpace Hubs PR grader: pass or fail, reasoning, and rubric violations. Give the rubric as a list of rules, or pass goal_id to use that goal's written rubric. Nothing is saved.",
      inputSchema: {
        title: z.string().max(500),
        body: z.string().max(40_000).default(""),
        comments: z
          .array(z.object({ user: z.string().max(200).optional(), body: z.string().max(20_000) }))
          .max(200)
          .default([]),
        ref: z.string().max(200).optional().describe('The PR\'s number or id, e.g. "!456".'),
        rubric: z.array(z.string().min(1).max(500)).min(1).max(50).optional(),
        goal_id: z.string().min(1).max(200).optional(),
      },
      annotations: AI_READ,
    },
    run(
      "grade_pr",
      async (args: {
        title: string;
        body: string;
        comments: Array<{ user?: string; body: string }>;
        ref?: string;
        rubric?: string[];
        goal_id?: string;
      }) => {
        let rubric = args.rubric;
        if (!rubric && args.goal_id) {
          const detail = await data.goalDetail(principal, args.goal_id);
          rubric = rubricLines(detail.rubric);
        }
        if (!rubric || rubric.length === 0) {
          throw new HttpError(
            400,
            "validation_error",
            "Give a rubric, or a goal_id whose goal has a written rubric.",
          );
        }
        budget.spend(budgetKey);
        const out = await agents.gradePr(
          { id: args.ref ?? "mcp", title: args.title, body: args.body, comments: args.comments },
          rubric,
        );
        return { ...out.verdict, rubric, model: out.model, saved: false };
      },
    ),
  );
}

/** A written rubric as grader rules: one per non-empty line, bullets stripped. */
export function rubricLines(rubric: string | null): string[] {
  if (!rubric) return [];
  return rubric
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim())
    .filter(Boolean)
    .map((l) => l.slice(0, 500))
    .slice(0, 50);
}

export function registerAnalysisPrompts(server: McpServer): void {
  server.registerPrompt(
    "plan_to_clear_goal",
    {
      title: "Plan to clear a goal",
      description: "Build a week-by-week plan to reach a goal's next tier before its due date.",
      argsSchema: { goal_id: z.string().describe("The goal's id, from list_goals.") },
    },
    ({ goal_id }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: [
              `Help me clear my eSpace Hubs goal ${goal_id}.`,
              "1. Call get_goal and gap_to_next_tier for it.",
              "2. Tell me in two sentences where I stand and what the next tier needs.",
              "3. Using the due date, the cadence and the latest period totals, build a week-by-week plan with concrete actions and the reading I should log each week.",
              "4. Say what evidence would prove each step (merged PRs, tickets, reviews).",
              "5. If the goal has no tier criteria or no tracker, say so and offer to run analyze_goals instead.",
              "Ask before saving anything.",
            ].join("\n"),
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    "prepare_my_review",
    {
      title: "Prepare my review",
      description: "Draft a self-review from goals, tiers, trends and starred evidence, and flag the gaps.",
    },
    () => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: [
              "Help me prepare my performance review from eSpace Hubs.",
              "1. Call goal_health, progress_report (12 weeks), list_evidence and check_goal_plan.",
              "2. Call my_grades for my manager's grades. If list_past_cycles shows an archived cycle, call compare_cycles too.",
              "3. Draft a self-review per objective: what I achieved, the tier, and the evidence that backs it (cite PRs, tickets and readings by name).",
              "4. List the weak spots honestly: goals behind, goals with no evidence, and plan problems.",
              "5. End with three things I can still do before the review to improve the outcome.",
            ].join("\n"),
          },
        },
      ],
    }),
  );
}
