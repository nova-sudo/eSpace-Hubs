/**
 * Guided processes in chat: open_process (the card, and where the user
 * stands) and the small writes its steps need that no other tool has.
 * Everything else a step saves goes through the existing write tools.
 *
 * Registered for read-and-write tokens only, like the forms.
 */

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { resolveHubsForCapabilities } from "@espace-devhub/shared/hubs";
import type { CompletionPlanGoal, GoalTier } from "../../db/types.js";
import { appOrigin } from "../../lib/app-url.js";
import { effectiveCapabilities } from "../../lib/user-roles.js";
import { HttpError } from "../../middleware/error-handler.js";
import { cardMeta } from "./cards.js";
import type { McpData } from "./data.js";
import { planGrid } from "./entries.js";
import { needsContext, owedPeriods } from "./forms.js";
import { PROCESS_IDS, STEP_IDS, TOOL_IDS, type ProcessId, type ProcessResult, type ToolId } from "./process-model.js";
import { draftActions, livePlan, planCandidates, processDetail, processList, skipKey, TOOL_TEXT, type ProcessFacts } from "./processes.js";
import type { McpPrincipal } from "./tokens.js";
import type { McpWrites } from "./writes.js";

type Run = <A>(tool: string, body: (args: A) => Promise<unknown>) => (args: A) => Promise<CallToolResult>;

const OPENS = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const;
const SAVES = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const REPLACES = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false } as const;
const TESTS = { readOnlyHint: true, destructiveHint: false, openWorldHint: true } as const;

const ENTRY_LIMIT = 500;
const MAX_PLAN_GOALS = 50;
const goalId = z.string().min(1).max(200);
const tier = z.enum(["achieved", "over_achieved", "role_model"]);
const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.");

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
    const [tree, health, evidence, integrations, guided] = await Promise.all([
      data.goalTree(principal),
      data.goalHealth(principal),
      data.listEvidence(principal, 200),
      data.integrations?.(principal) ?? [],
      data.guided?.(principal) ?? {},
    ]);
    const goals = [...tree.l1s, ...tree.assigned].flatMap((l1) => l1.l2s ?? []);
    const loaded = await Promise.all(goals.map(async (g) => {
      const spec = await data.goalSpec(principal, g.id);
      const asks = (spec?.context as { required?: unknown } | undefined)?.required === true;
      return { id: g.id, spec, open: asks && needsContext(spec, await data.goalContextAnswers(principal, g.id)) };
    }));
    return {
      now: now(),
      tree,
      health,
      specs: new Map(loaded.flatMap((x) => (x.spec ? [[x.id, x.spec] as const] : []))),
      questions: loaded.filter((x) => x.open).map((x) => x.id),
      evidence,
      integrations,
      guided,
      ...toolsFor(principal.user),
    };
  }

  /** A write this server was started without (tests, older stubs). */
  function need<K extends "linkEvidence" | "saveGuided" | "tickPlanAction" | "testIntegration">(name: K): NonNullable<McpWrites[K]> {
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

  const planView = (goals: CompletionPlanGoal[], titles: Map<string, string>, status: "draft" | "active") => ({
    status,
    goals: goals.map((g) => ({
      goalId: g.goalId,
      title: titles.get(g.goalId) ?? null,
      tier: g.tier,
      actions: g.actions.map((a) => ({ id: a.id, title: a.title, due: a.due, done: a.doneAt !== null })),
    })),
  });
  const titlesOf = (f: Pick<ProcessFacts, "tree">) =>
    new Map([...f.tree.l1s, ...f.tree.assigned].flatMap((l1) => (l1.l2s ?? []).map((g) => [g.id, g.title] as const)));

  server.registerTool(
    "draft_completion_plan",
    {
      title: "Draft completion plan",
      description:
        "Start the user's Goal Completion Plan: for each goal and the tier they want, draft actions with dates from what the goal's data says is missing. Kept as a draft until save_completion_plan. Goals already in the plan with the same tier keep their actions; goals left out leave the plan.",
      inputSchema: { targets: z.array(z.object({ goal_id: goalId, tier })).min(1).max(MAX_PLAN_GOALS) },
      annotations: REPLACES,
    },
    run("draft_completion_plan", async ({ targets }: { targets: Array<{ goal_id: string; tier: GoalTier }> }) => {
      const f = await facts();
      const candidates = new Map(planCandidates(f).map((c) => [c.goalId, c]));
      const current = new Map((livePlan(f.guided, f.tree)?.goals ?? []).map((g) => [g.goalId, g]));
      const proven = new Set(f.evidence.flatMap((e) => e.goalIds ?? []));
      const wanted = new Map(targets.map((t) => [t.goal_id, t.tier]));
      const goals = await Promise.all([...wanted].map(async ([id, to]): Promise<CompletionPlanGoal> => {
        const kept = current.get(id);
        if (kept?.tier === to) return kept;
        const c = candidates.get(id);
        const target = c?.targets.find((t) => t.tier === to);
        if (!c || !target) {
          throw new HttpError(400, "validation_error", `"${titlesOf(f).get(id) ?? id}" can't aim for that tier. Use plan.candidates from open_process.`);
        }
        const spec = f.specs.get(id) ?? null;
        const [detail, entries] = await Promise.all([
          data.goalDetail(principal, id),
          spec?.widget === "COMPOSED" ? data.goalInputs(principal, id, ENTRY_LIMIT) : [],
        ]);
        const owed = new Set(owedPeriods(spec, entries, f.now.getTime()));
        const missed = owed.size > 0
          ? planGrid(spec!, entries, f.now.getTime()).windows.filter((w) => owed.has(w.number)).map((w) => w.label)
          : [];
        const actions = draftActions({
          detail, target, missed, dueDate: c.dueDate, now: f.now,
          hasQuestions: f.questions.includes(id),
          hasEvidence: proven.has(id),
        });
        return { goalId: id, tier: to, actions: actions.map((a) => ({ id: randomUUID(), title: a.title, due: a.due, doneAt: null })) };
      }));
      await need("saveGuided")(principal, { plan: { status: "draft", goals } });
      return planView(goals, titlesOf(f), "draft");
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
            title: z.string().trim().min(1).max(300),
            due: isoDay.optional(),
            done: z.boolean().optional(),
          })).min(1).max(20),
        })).min(1).max(MAX_PLAN_GOALS),
      },
      annotations: REPLACES,
    },
    run("save_completion_plan", async (args: {
      goals: Array<{ goal_id: string; tier: GoalTier; actions: Array<{ id?: string; title: string; due?: string; done?: boolean }> }>;
    }) => {
      const [tree, guided] = await Promise.all([data.goalTree(principal), data.guided?.(principal)]);
      const titles = titlesOf({ tree });
      const ids = args.goals.map((g) => g.goal_id);
      const unknown = ids.filter((id) => !titles.has(id));
      if (unknown.length > 0) throw new HttpError(404, "not_found", `Not one of your goals: ${unknown.join(", ")}.`);
      if (new Set(ids).size !== ids.length) throw new HttpError(400, "validation_error", "Each goal can be in the plan once.");
      const before = new Map((guided?.plan?.goals ?? []).flatMap((g) => g.actions).map((a) => [a.id, a]));
      const used = new Set<string>();
      const goals = args.goals.map((g): CompletionPlanGoal => ({
        goalId: g.goal_id,
        tier: g.tier,
        actions: g.actions.map((a) => {
          const old = a.id && !used.has(a.id) ? before.get(a.id) : undefined;
          if (old) used.add(old.id);
          const done = a.done ?? (old ? old.doneAt !== null : false);
          return { id: old?.id ?? randomUUID(), title: a.title, due: a.due ?? null, doneAt: done ? (old?.doneAt ?? now()) : null };
        }),
      }));
      await need("saveGuided")(principal, { plan: { status: "active", goals } });
      return { saved: true, ...planView(goals, titles, "active") };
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
