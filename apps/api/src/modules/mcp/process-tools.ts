/**
 * Guided processes in chat: open_process (the card, and where the user
 * stands) and the small writes its steps need that no other tool has.
 * Everything else a step saves goes through the existing write tools.
 *
 * Registered for read-and-write tokens only, like the forms.
 */

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { resolveHubsForCapabilities } from "@espace-devhub/shared/hubs";
import type { CompletionPlanGoal, GoalTier } from "../../db/types.js";
import { appOrigin } from "../../lib/app-url.js";
import { effectiveCapabilities } from "../../lib/user-roles.js";
import { HttpError } from "../../middleware/error-handler.js";
import { cardMeta } from "./cards.js";
import { day } from "../completion-plan/schemas.js";
import {
  editPlanActions, livePlan, mergeDraft, mergePlanGoals, PLAN_LIMITS, PLAN_TIERS, planGoalsView, removeFromPlan, type StoredPlan,
} from "../completion-plan/plan.js";
import { draftPlanGoals, loadPlanFacts } from "../completion-plan/service.js";
import type { GoalTreeView, McpData } from "./data.js";
import { PROCESS_IDS, STEP_IDS, TOOL_IDS, type ProcessId, type ProcessResult, type ToolId } from "./process-model.js";
import { processDetail, processList, skipKey, TOOL_TEXT, type ProcessFacts } from "./processes.js";
import type { McpPrincipal } from "./tokens.js";
import type { McpWrites } from "./writes.js";

type Run = <A>(tool: string, body: (args: A) => Promise<unknown>) => (args: A) => Promise<CallToolResult>;

const OPENS = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const;
const SAVES = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const REPLACES = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false } as const;
const TESTS = { readOnlyHint: true, destructiveHint: false, openWorldHint: true } as const;

const goalId = z.string().min(1).max(200);
const tier = z.enum(PLAN_TIERS);
const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.");

/** The stored plan's goals that still exist. */
const liveGoals = (stored: StoredPlan | undefined, tree: GoalTreeView): CompletionPlanGoal[] => livePlan({ plan: stored }, tree)?.goals ?? [];

/** The tools this user's hubs measure with, and the settings page that connects them. */
export function toolsFor(user: McpPrincipal["user"]): { toolIds: ToolId[]; settingsUrl: string } {
  const hubs = resolveHubsForCapabilities(effectiveCapabilities(user)).filter((h) => h.allowedIntegrations.length > 0);
  const hub = hubs.find((h) => h.id === "dev") ?? hubs[0];
  return {
    // Only what that one settings page can connect.
    toolIds: TOOL_IDS.filter((id) => hub?.allowedIntegrations.includes(id)),
    settingsUrl: `${appOrigin()}/${hub?.id ?? "dev"}/settings?tab=integrations`,
  };
}

export function registerProcessTools(
  server: McpServer,
  principal: McpPrincipal,
  data: McpData,
  writes: McpWrites,
  run: Run,
  now: () => Date,
): void {
  async function facts(): Promise<ProcessFacts> {
    const [plan, integrations] = await Promise.all([loadPlanFacts(data, principal, now()), data.integrations?.(principal) ?? []]);
    return { ...plan, integrations, ...toolsFor(principal.user) };
  }

  /** A write this server was started without (tests, older stubs). */
  function need<K extends "linkEvidence" | "saveGuided" | "changePlan" | "tickPlanAction" | "testIntegration">(name: K): NonNullable<McpWrites[K]> {
    const fn = writes[name];
    if (!fn) throw new HttpError(503, "unavailable", "This isn't available on this server.");
    return fn.bind(writes) as NonNullable<McpWrites[K]>;
  }

  server.registerTool(
    "open_process",
    {
      title: "Open a guided process",
      description:
        "Open a step-by-step process the user clicks through, showing what is done and what is next: connect (connect GitHub, GitLab or Jira), goals (add goals and analyze them), evidence (prepare evidence), plan (Goal Completion Plan). Omit process to show the list, for example when the user asks how to start or what they can do here. Progress is kept, so opening it again carries on where they stopped. If the app shows the card, stop there and let the user click; if it doesn't, walk them through the step whose state is \"now\", following its \"how\".",
      inputSchema: { process: z.enum(PROCESS_IDS).optional() },
      annotations: OPENS,
      _meta: cardMeta("process"),
    },
    run("open_process", async ({ process }: { process?: ProcessId }): Promise<ProcessResult> => {
      const f = await facts();
      return {
        heading: "What do you want to do?",
        process: process ? processDetail(process, f) : null,
        processes: processList(f),
      };
    }),
  );

  server.registerTool(
    "update_process",
    {
      title: "Update a guided process",
      description:
        "Remember a choice in a guided process: the tools the user works with (process connect), or a step they want to skip for now. A skipped step is asked again after a month.",
      inputSchema: {
        process: z.enum(PROCESS_IDS),
        tools: z.array(z.enum(TOOL_IDS)).min(1).optional(),
        skip: z.string().max(32).optional().describe("The id of the step to skip, from open_process."),
      },
      annotations: SAVES,
    },
    run("update_process", async ({ process, tools, skip }: { process: ProcessId; tools?: ToolId[]; skip?: string }) => {
      if (tools && process !== "connect") throw new HttpError(400, "validation_error", "tools goes with process connect.");
      if (skip !== undefined && !(STEP_IDS[process] as readonly string[]).includes(skip)) {
        throw new HttpError(400, "validation_error", `No such step. ${process} has: ${STEP_IDS[process].join(", ")}.`);
      }
      if (!tools && skip === undefined) throw new HttpError(400, "validation_error", "Pass tools or skip.");
      await need("saveGuided")(principal, {
        ...(tools ? { tools: [...new Set(tools)] } : {}),
        ...(skip !== undefined ? { skip: skipKey(process, skip) } : {}),
      });
      return { saved: true };
    }),
  );

  server.registerTool(
    "check_integrations",
    {
      title: "Check integrations",
      description:
        "Test the user's connected tools (GitHub, GitLab, Jira, Jenkins) by asking each one who they are, and say which work. Connecting or reconnecting happens on the website, never in the chat.",
      inputSchema: {},
      annotations: TESTS,
    },
    run("check_integrations", async () => {
      const test = need("testIntegration");
      const connected = new Set(((await data.integrations?.(principal)) ?? []).map((i) => i.providerId));
      await Promise.all(TOOL_IDS.filter((id) => connected.has(id)).map((id) => test(principal, id)));
      const { connect } = processDetail("connect", await facts());
      return {
        tools: connect!.tools.filter((t) => t.connected).map(({ id, works, problem }) => ({ id, label: TOOL_TEXT[id].label, works: works === true, problem })),
        notConnected: connect!.tools.filter((t) => !t.connected).map((t) => t.label),
        settingsUrl: connect!.settingsUrl,
      };
    }),
  );

  server.registerTool(
    "link_evidence",
    {
      title: "Link evidence to goals",
      description:
        "For evidence that is already starred (ids from list_evidence): say which goals it supports (goal_ids; an empty list means none) and what it achieved (impact, one line). Only what you pass changes. Show the user your suggestions and save once they agree.",
      inputSchema: {
        items: z.array(z.object({
          id: z.string().min(1).max(256),
          goal_ids: z.array(goalId).max(20).optional(),
          impact: z.string().trim().max(4_000).optional(),
        })).min(1).max(100),
      },
      annotations: SAVES,
    },
    run("link_evidence", async ({ items }: { items: Array<{ id: string; goal_ids?: string[]; impact?: string }> }) => {
      const tree = await data.goalTree(principal);
      const known = new Set([...tree.l1s, ...tree.assigned].flatMap((l1) => (l1.l2s ?? []).map((g) => g.id)));
      const unknown = [...new Set(items.flatMap((i) => i.goal_ids ?? []))].filter((id) => !known.has(id));
      if (unknown.length > 0) {
        throw new HttpError(404, "not_found", `Not one of your goals: ${unknown.join(", ")}. Use the goal ids from list_goals.`);
      }
      if (items.some((i) => !i.goal_ids && i.impact === undefined)) {
        throw new HttpError(400, "validation_error", "Give each item goal_ids, impact or both.");
      }
      const saved = await need("linkEvidence")(principal, items.map((i) => ({
        id: i.id,
        ...(i.goal_ids ? { goalIds: [...new Set(i.goal_ids)] } : {}),
        ...(i.impact !== undefined ? { impact: i.impact } : {}),
      })));
      if (saved.length === 0) throw new HttpError(404, "not_found", "None of these are starred. Use the ids from list_evidence.");
      return { saved: saved.length, notStarred: items.map((i) => i.id).filter((id) => !saved.includes(id)) };
    }),
  );

  const planView = (goals: CompletionPlanGoal[], tree: GoalTreeView, status: "draft" | "active") => ({ status, goals: planGoalsView(goals, tree) });

  server.registerTool(
    "draft_completion_plan",
    {
      title: "Draft completion plan",
      description:
        "Start the user's Goal Completion Plan: for each goal and the tier they want, draft actions with dates from what the goal's data says is missing. Goals you don't name stay as they are, and so do goals already in the plan for the same tier; a goal named with another tier gets new actions. The plan is then a draft until the user saves it. To add, reword or move single actions use update_plan_actions, and remove_from_plan to take something out.",
      inputSchema: {
        targets: z.array(z.object({ goal_id: goalId, tier })).min(1).max(PLAN_LIMITS.goals),
        leave_out: z.array(goalId).max(PLAN_LIMITS.goals).optional().describe("Goals to take out of the plan, only when the user asked for that."),
      },
      annotations: REPLACES,
    },
    run("draft_completion_plan", async ({ targets, leave_out }: { targets: Array<{ goal_id: string; tier: GoalTier }>; leave_out?: string[] }) => {
      const f = await facts();
      const drafted = await draftPlanGoals(data, principal, f, targets.map((t) => ({ goalId: t.goal_id, tier: t.tier })), "Use plan.candidates from open_process.");
      const plan = await need("changePlan")(principal, (stored) => {
        const current = liveGoals(stored, f.tree);
        const goals = mergeDraft(current, drafted, leave_out);
        // Naming only what is planned already changes nothing, so a saved plan stays saved.
        const same = goals.length === current.length && goals.every((g, i) => g === current[i] || JSON.stringify(g) === JSON.stringify(current[i]));
        return { status: same && stored ? stored.status : "draft", goals };
      });
      return planView(plan.goals, f.tree, plan.status);
    }),
  );

  server.registerTool(
    "save_completion_plan",
    {
      title: "Save completion plan",
      description:
        "Save the user's Goal Completion Plan, replacing the current one: each goal, the tier to reach and the actions with dates. Pass an action's id to keep it (and whether it is done); leave the id out for a new one. Show the plan first and save once the user agrees.",
      inputSchema: {
        goals: z.array(z.object({
          goal_id: goalId,
          tier,
          actions: z.array(z.object({
            id: z.string().min(1).max(64).optional(),
            title: z.string().trim().min(1).max(PLAN_LIMITS.title),
            due: isoDay.optional(),
            done: z.boolean().optional(),
          })).min(1).max(PLAN_LIMITS.actionsPerGoal),
        })).min(1).max(PLAN_LIMITS.goals),
      },
      annotations: REPLACES,
    },
    run("save_completion_plan", async (args: {
      goals: Array<{ goal_id: string; tier: GoalTier; actions: Array<{ id?: string; title: string; due?: string; done?: boolean }> }>;
    }) => {
      const tree = await data.goalTree(principal);
      const wanted = args.goals.map((g) => ({ goalId: g.goal_id, tier: g.tier, actions: g.actions }));
      const { goals } = await need("changePlan")(principal, (stored) => ({ status: "active", goals: mergePlanGoals(wanted, stored, tree, now()) }));
      return { saved: true, ...planView(goals, tree, "active") };
    }),
  );

  const planned = (stored: StoredPlan | undefined, tree: GoalTreeView) => {
    const goals = liveGoals(stored, tree);
    if (!stored || goals.length === 0) throw new HttpError(404, "not_found", "There is no completion plan yet. Start one with draft_completion_plan.");
    return { status: stored.status, goals };
  };

  server.registerTool(
    "update_plan_actions",
    {
      title: "Update plan actions",
      description:
        "Change single actions of the user's Goal Completion Plan, draft or saved: add some, or change the wording or date of others (ids from open_process, process plan). Nothing else in the plan changes, and it stays a draft or saved as it was. An action for a goal that isn't in the plan yet needs that goal's tier. due null clears a date. Use remove_from_plan to take an action out.",
      inputSchema: {
        add: z.array(z.object({
          goal_id: goalId,
          title: z.string().trim().min(1).max(PLAN_LIMITS.title),
          due: day.optional(),
          tier: tier.optional().describe("Only for a goal that isn't in the plan yet."),
        })).max(PLAN_LIMITS.actionsPerGoal).optional(),
        edit: z.array(z.object({
          action_id: z.string().min(1).max(64),
          title: z.string().trim().min(1).max(PLAN_LIMITS.title).optional(),
          due: day.nullable().optional(),
        })).max(100).optional(),
      },
      annotations: { ...SAVES, idempotentHint: false },
    },
    run("update_plan_actions", async ({ add = [], edit = [] }: {
      add?: Array<{ goal_id: string; title: string; due?: string; tier?: GoalTier }>;
      edit?: Array<{ action_id: string; title?: string; due?: string | null }>;
    }) => {
      if (add.length + edit.length === 0 || edit.some((e) => e.title === undefined && e.due === undefined)) {
        throw new HttpError(400, "validation_error", "Say what to add, or the new title or date of each action to change.");
      }
      const tree = await data.goalTree(principal);
      const changes = {
        add: add.map((a) => ({ goalId: a.goal_id, tier: a.tier, title: a.title, due: a.due })),
        edit: edit.map((e) => ({ actionId: e.action_id, title: e.title, due: e.due })),
      };
      const plan = await need("changePlan")(principal, (stored) => {
        const { status, goals } = planned(stored, tree);
        return { status, goals: editPlanActions(goals, changes, tree) };
      });
      return { saved: true, ...planView(plan.goals, tree, plan.status) };
    }),
  );

  server.registerTool(
    "remove_from_plan",
    {
      title: "Remove from the plan",
      description:
        "Take actions, or whole goals with all their actions, out of the user's Goal Completion Plan, draft or saved. Only what you name goes; a goal whose last action goes leaves the plan too. The goals themselves are not deleted. Action ids are in open_process (process: plan). If the user finished an action, tick it with tick_plan_action instead.",
      inputSchema: {
        action_ids: z.array(z.string().min(1).max(64)).max(100).optional(),
        goal_ids: z.array(goalId).max(PLAN_LIMITS.goals).optional(),
      },
      annotations: REPLACES,
    },
    run("remove_from_plan", async ({ action_ids = [], goal_ids = [] }: { action_ids?: string[]; goal_ids?: string[] }) => {
      if (action_ids.length + goal_ids.length === 0) throw new HttpError(400, "validation_error", "Say which actions or goals to take out.");
      const tree = await data.goalTree(principal);
      const plan = await need("changePlan")(principal, (stored) => {
        const { status, goals } = planned(stored, tree);
        return { status, goals: removeFromPlan(goals, { actionIds: action_ids, goalIds: goal_ids }) };
      });
      return { saved: true, ...planView(plan.goals, tree, plan.status) };
    }),
  );

  server.registerTool(
    "tick_plan_action",
    {
      title: "Tick plan action",
      description: "Mark one action of the user's Goal Completion Plan done, or not done again. Action ids are in open_process (process: plan).",
      inputSchema: { action_id: z.string().min(1).max(64), done: z.boolean().default(true) },
      annotations: SAVES,
    },
    run("tick_plan_action", async ({ action_id, done }: { action_id: string; done: boolean }) => {
      if (!(await need("tickPlanAction")(principal, action_id, done ? now() : null))) {
        throw new HttpError(404, "not_found", "That action isn't in the plan any more. Open the plan again.");
      }
      return { saved: true, actionId: action_id, done };
    }),
  );
}
