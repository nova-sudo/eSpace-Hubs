/**
 * What a manager does for their reports, from an assistant: decide tracker
 * approvals, grade goals, answer disputed grades and assign shared goals.
 * Reading the team (health, notes, trends) is manager-read-tools.ts.
 *
 * Each tool takes ids and choices rather than prose, so an in-chat card can
 * drive it from buttons and pickers. The rules, the audit row and the notice
 * to the report come from the services behind the website's routes.
 */

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { CAPABILITIES } from "@espace-devhub/shared/capabilities";
import { z } from "zod";
import type { GoalTier } from "../../db/types.js";
import { effectiveCapabilities } from "../../lib/user-roles.js";
import { HttpError } from "../../middleware/error-handler.js";
import { checkAssignableSpec } from "../assigned-goals/controller.js";
import { TIER_LABEL } from "../manager/actions.js";
import type { AgentBudget, McpAgents } from "./agents.js";
import { cardMeta } from "./cards.js";
import { approvalsView, assignablePeopleView, claimsView, gradingQueueView, LADDER_ROW, sharedGoalPreview } from "./manager-action-views.js";
import type { McpManagerActions } from "./manager-actions.js";
import { PLAN_CADENCES, PLAN_FIELD_KINDS, quickPlanSpec, type QuickPlan } from "./shared-goal-plan.js";
import { canReadTeam, canWriteTeam } from "./team-access.js";
import type { McpPrincipal } from "./tokens.js";

type Run = <A>(tool: string, body: (args: A) => Promise<unknown>) => (args: A) => Promise<CallToolResult>;

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const;
const PREVIEW = { readOnlyHint: true, destructiveHint: false, openWorldHint: true } as const;
/** Final for the report: they are notified as soon as it is saved. */
const DECIDES = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false } as const;

const reportId = z.string().min(1).max(64).describe("The report's id (user.id in the lists).");
const goalId = z.string().min(1).max(200);
const tier = z.enum(["not_achieved", "achieved", "over_achieved", "role_model"]);
const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.");

const ladderEdit = z
  .object({
    not_achieved: z.string().max(2_000),
    achieved: z.string().max(2_000),
    over_achieved: z.string().max(2_000),
    role_model: z.string().max(2_000),
  })
  .partial()
  .strict();
type LadderEdit = z.infer<typeof ladderEdit>;

/** A stored ladder with only the edited rows replaced: the service takes all four. */
function mergeLadder(
  current: Record<string, string> | null,
  edit: LadderEdit | undefined,
): Record<string, string> | undefined {
  if (!edit || Object.keys(edit).length === 0) return undefined;
  const out: Record<string, string> = { ...current };
  for (const [k, v] of Object.entries(edit)) out[LADDER_ROW[k as GoalTier]] = v as string;
  return out;
}

export interface ManagerActionDeps {
  actions: McpManagerActions;
  agents?: McpAgents;
  budget: AgentBudget;
  now: () => Date;
}

export function registerManagerActionTools(
  server: McpServer,
  principal: McpPrincipal,
  run: Run,
  deps: ManagerActionDeps,
): void {
  if (!canReadTeam(principal)) return;
  const { actions, now } = deps;
  server.registerTool(
    "list_approvals",
    {
      title: "Trackers waiting for my approval",
      description:
        "Build-your-own trackers my reports submitted that wait for my decision, oldest first: who, which goal, what they fill in and how often, what is read automatically, the plan's periods and the tier levels they will be graded against. Decide one with decide_approval.",
      inputSchema: {},
      annotations: READ_ONLY,
      _meta: cardMeta("approvals"),
    },
    run("list_approvals", async () => approvalsView(await actions.approvals(principal), now())),
  );

  server.registerTool(
    "list_grading_queue",
    {
      title: "Goals waiting for my grade",
      description:
        "What needs a grading decision from me: goals that are mine to judge and have no grade yet, and grades a report disagreed with. Grade with set_goal_grade; answer a disagreement with answer_grade_dispute.",
      inputSchema: {},
      annotations: READ_ONLY,
      _meta: cardMeta("grading"),
    },
    run("list_grading_queue", async () => {
      const [queue, disputes] = await Promise.all([actions.toGrade(principal), actions.disputes(principal)]);
      return gradingQueueView(queue, disputes, now());
    }),
  );

  const claims = actions.claims?.bind(actions);
  if (claims) {
    server.registerTool(
      "list_claims_to_confirm",
      {
        title: "Claims waiting for me",
        description:
          "What my reports ask me to confirm about goals the app measures by itself, oldest first: a part no tool shows (on-call cover, hours saved, preventive actions), an explanation of a number, or a defect they say wasn't theirs. Until I confirm it, nothing counts. Decide one with decide_claim.",
        inputSchema: {},
        annotations: READ_ONLY,
        _meta: cardMeta("claims"),
      },
      run("list_claims_to_confirm", async () => claimsView(await claims(principal), now())),
    );
  }

  if (!canWriteTeam(principal)) return;

  const decideClaim = actions.decideClaim?.bind(actions);
  if (decideClaim) {
    server.registerTool(
      "decide_claim",
      {
        title: "Confirm or decline a claim",
        description:
          "Answer one claim from list_claims_to_confirm. A confirmed defect stops counting against the report; declining needs a note saying why. The report is notified at once. Only call this with a decision the user made.",
        inputSchema: {
          user_id: reportId,
          claim_id: z.string().min(1).max(64),
          decision: z.enum(["confirm", "decline"]),
          note: z.string().max(2_000).default(""),
        },
        annotations: DECIDES,
      },
      run("decide_claim", async (a: { user_id: string; claim_id: string; decision: "confirm" | "decline"; note: string }) => {
        const out = await decideClaim(principal, a.user_id, a.claim_id, { decision: a.decision, note: a.note });
        return { saved: true, report: out.report, goal: out.goal, about: out.claim.subjectLabel, status: out.claim.status };
      }),
    );
  }

  server.registerTool(
    "decide_approval",
    {
      title: "Approve or send back a tracker",
      description:
        "Decide one tracker from list_approvals. approve makes it live; send_back returns it to the report with your note. The report is notified at once. When approving you can adjust the levels: pass only the rows that change. Only call this with a decision the user made.",
      inputSchema: {
        user_id: reportId,
        goal_id: goalId,
        decision: z.enum(["approve", "send_back"]),
        note: z.string().max(2_000).optional().describe("For send_back: what should change."),
        levels: ladderEdit.optional().describe("Edited whole-cycle levels, approve only."),
        levels_per_period: ladderEdit.optional().describe("Edited per-period levels, approve only."),
      },
      annotations: DECIDES,
    },
    run(
      "decide_approval",
      async (a: {
        user_id: string;
        goal_id: string;
        decision: "approve" | "send_back";
        note?: string;
        levels?: LadderEdit;
        levels_per_period?: LadderEdit;
      }) => {
        const edits: { tiers?: unknown; cadenceTiers?: unknown } = {};
        if (a.decision === "approve" && (a.levels || a.levels_per_period)) {
          const item = (await actions.approvals(principal)).find(
            (i) => i.user.id === a.user_id && i.goal.id === a.goal_id,
          );
          if (!item) throw new HttpError(409, "not_pending", "This goal isn't waiting for approval any more.");
          edits.tiers = mergeLadder(item.tiers, a.levels);
          edits.cadenceTiers = mergeLadder(item.cadenceTiers, a.levels_per_period);
        }
        const out = await actions.decide(principal, a.user_id, a.goal_id, {
          decision: a.decision === "approve" ? "approve" : "request_changes",
          note: a.note?.trim() ?? "",
          ...edits,
        });
        return {
          saved: true,
          decision: a.decision,
          report: out.report,
          goal: out.goalTitle,
          levelsChanged: out.laddersChanged,
          left: (await actions.approvals(principal)).length,
        };
      },
    ),
  );

  server.registerTool(
    "set_goal_grade",
    {
      title: "Grade a report's goal",
      description:
        "Set my grade on one of my reports' goals. It is the grade of record, outranks the AI's, and the report is notified at once; an earlier grade stays in the history. period defaults to this year. Only save a tier the user chose: never pick one for them.",
      inputSchema: {
        user_id: reportId,
        goal_id: goalId,
        tier,
        note: z.string().max(4_000).optional().describe("Why. The report sees it."),
        period: z
          .string()
          .max(10)
          .optional()
          .describe('"2026", "2026-Q1", "2026-H1" or "2026-03". Defaults to this year.'),
      },
      annotations: DECIDES,
    },
    run(
      "set_goal_grade",
      async (a: { user_id: string; goal_id: string; tier: GoalTier; note?: string; period?: string }) =>
        gradeResult(
          await actions.grade(principal, a.user_id, a.goal_id, {
            tier: a.tier,
            note: a.note?.trim() ?? "",
            ...(a.period ? { periodKey: a.period } : {}),
          }),
        ),
    ),
  );

  server.registerTool(
    "answer_grade_dispute",
    {
      title: "Answer a disputed grade",
      description:
        "Answer a report who disagreed with a grade (disputes in list_grading_queue). keep leaves the tier and sends them your reason; change sets a new tier. Either way it is recorded as a new grade for the same period and they are notified. Only answer with what the user decided.",
      inputSchema: {
        user_id: reportId,
        goal_id: goalId,
        answer: z.enum(["keep", "change"]),
        tier: tier.optional().describe("For change: the new tier."),
        note: z.string().max(4_000).optional().describe("Your reason. Needed for keep."),
        grade_id: z.string().max(64).optional().describe("gradeId from the list, so a newer grade isn't overwritten."),
      },
      annotations: DECIDES,
    },
    run(
      "answer_grade_dispute",
      async (a: {
        user_id: string;
        goal_id: string;
        answer: "keep" | "change";
        tier?: GoalTier;
        note?: string;
        grade_id?: string;
      }) => {
        const current = await actions.currentGrade(principal, a.user_id, a.goal_id);
        if (!current?.ack?.disagree || (a.grade_id && current.eventId !== a.grade_id)) {
          throw new HttpError(409, "not_disputed", "This grade isn't disputed any more. Check list_grading_queue.");
        }
        const note = a.note?.trim() ?? "";
        if (a.answer === "keep") {
          if (!note) throw new HttpError(400, "validation_error", "Say why you're keeping the grade in note.");
          if (note === current.note) {
            throw new HttpError(400, "validation_error", "That is the note they already disagreed with. Add your answer.");
          }
        } else if (!a.tier || a.tier === current.tier) {
          throw new HttpError(400, "validation_error", `Pick a tier other than ${TIER_LABEL[current.tier]}, or keep the grade.`);
        }
        return {
          answer: a.answer,
          ...gradeResult(
            await actions.grade(principal, a.user_id, a.goal_id, {
              tier: a.answer === "keep" ? current.tier : a.tier!,
              note,
              periodKey: current.periodKey,
            }),
          ),
        };
      },
    ),
  );

  // Assigning is its own capability on the website, so it is here too.
  if (!effectiveCapabilities(principal.user).has(CAPABILITIES.ASSIGNED_GOALS_MANAGE)) return;

  server.registerTool(
    "list_assignable_people",
    {
      title: "People I can assign a goal to",
      description:
        "Who can be given a shared goal: my direct reports, or everyone in the organization with everyone: true. Only people marked canFill can be assigned one; the others can be viewers.",
      inputSchema: { everyone: z.boolean().default(false) },
      annotations: READ_ONLY,
    },
    run("list_assignable_people", async ({ everyone }: { everyone: boolean }) => {
      const all = assignablePeopleView(await actions.people(principal), principal.userId.toHexString());
      return { people: everyone ? all : all.filter((x) => x.myReport) };
    }),
  );

  const quickPlan = z.object({
    cadence: z.enum(PLAN_CADENCES),
    periods: z.number().int().min(1).max(53).describe("How many times it is filled in."),
    start_date: isoDay.optional().describe("Defaults to today."),
    prompt: z.string().max(500).optional().describe("One line shown above the form."),
    fields: z
      .array(
        z.object({
          label: z.string().trim().min(1).max(200),
          kind: z.enum(PLAN_FIELD_KINDS),
          unit: z.string().max(40).optional(),
          options: z.array(z.string().trim().min(1).max(100)).max(20).optional().describe("For select."),
          optional: z.boolean().optional(),
        }),
      )
      .min(1)
      .max(10),
  });

  server.registerTool(
    "open_assign_goal",
    {
      title: "Assign a goal",
      description:
        "Open the form to assign a shared goal to my reports, prefilled with whatever the user already said. They pick the schedule, what to fill in and the people, check the plan, and assign it from the form. It saves nothing by itself. For a plan written in prose or a document, use preview_shared_goal with description instead.",
      inputSchema: {
        title: z.string().trim().max(300).optional(),
        plan: quickPlan.partial().optional(),
        assignee_ids: z.array(z.string().min(1).max(64)).max(500).optional().describe("From list_assignable_people."),
      },
      annotations: READ_ONLY,
      _meta: cardMeta("assign-goal"),
    },
    run("open_assign_goal", async (a: { title?: string; plan?: Partial<QuickPlan>; assignee_ids?: string[] }) => {
      const all = assignablePeopleView(await actions.people(principal), principal.userId.toHexString());
      const picked = new Set(a.assignee_ids ?? []);
      return {
        saved: false as const,
        draft: { title: a.title ?? "", plan: a.plan ?? {}, assigneeIds: all.filter((x) => x.canFill && picked.has(x.id)).map((x) => x.id) },
        people: all.filter((x) => x.canFill && (x.myReport || picked.has(x.id))),
      };
    }),
  );

  server.registerTool(
    "preview_shared_goal",
    {
      title: "Preview a shared goal",
      description:
        "Draft the plan for a goal I'll assign, without saving it. Pass plan (how often, how many times, what to fill in) for a simple one, or description (and document_text) to have the composer build it. Show the preview, then call assign_goal with the returned spec.",
      inputSchema: {
        title: z.string().trim().min(1).max(300),
        plan: quickPlan.optional(),
        description: z.string().min(3).max(2_000).optional(),
        document_text: z.string().min(1).max(20_000).optional(),
      },
      annotations: PREVIEW,
      _meta: cardMeta("assign-goal"),
    },
    run(
      "preview_shared_goal",
      async (a: { title: string; plan?: QuickPlan; description?: string; document_text?: string }) => {
        let raw: Record<string, unknown>;
        let notCovered: string[] = [];
        if (a.plan) {
          raw = quickPlanSpec(a.title, a.plan);
        } else if (a.description || a.document_text) {
          if (!deps.agents) {
            throw new HttpError(503, "ai_unconfigured", "The AI agents aren't available on this server.");
          }
          deps.budget.spend(principal.tokenId.toHexString());
          const out = await deps.agents.compose(
            { orgId: principal.orgId, userId: principal.userId },
            {
              goalId: "asg_draft",
              goalTitle: a.title,
              description: a.description?.trim() || `Track the plan for "${a.title}".`,
              ...(a.document_text ? { documentText: a.document_text } : {}),
            },
          );
          raw = out.spec;
          notCovered = out.unrepresented;
        } else {
          throw new HttpError(400, "validation_error", "Pass plan, or a description of what to track.");
        }
        const spec = checkAssignableSpec({ ...raw, title: a.title });
        return sharedGoalPreview(a.title, spec, notCovered);
      },
    ),
  );

  server.registerTool(
    "assign_goal",
    {
      title: "Assign a shared goal",
      description:
        "Create a shared goal and assign it. Each assignee gets it on their Goals page and is notified at once; viewers only see the progress. Takes ids from list_assignable_people and the spec from preview_shared_goal. Confirm the people and the plan with the user first.",
      inputSchema: {
        title: z.string().trim().min(1).max(300),
        spec: z.record(z.string(), z.unknown()),
        assignee_ids: z.array(z.string().min(1).max(64)).min(1).max(500),
        viewer_ids: z.array(z.string().min(1).max(64)).max(500).default([]),
        description: z.string().max(4_000).optional(),
        code: z.string().trim().max(200).optional().describe("Goal code, when a tier policy should govern it."),
        grace_hours: z.number().min(0).max(720).default(0).describe("Hours after a due day before it counts as late."),
        time_zone: z.string().max(64).optional().describe("IANA zone for due days. Defaults to Africa/Cairo."),
      },
      annotations: DECIDES,
    },
    run(
      "assign_goal",
      async (a: {
        title: string;
        spec: Record<string, unknown>;
        assignee_ids: string[];
        viewer_ids: string[];
        description?: string;
        code?: string;
        grace_hours: number;
        time_zone?: string;
      }) => {
        const goal = await actions.assign(principal, {
          title: a.title,
          spec: a.spec,
          assigneeIds: a.assignee_ids,
          viewerIds: a.viewer_ids,
          graceHours: a.grace_hours,
          ...(a.description ? { description: a.description } : {}),
          ...(a.code ? { code: a.code } : {}),
          ...(a.time_zone ? { timeZone: a.time_zone } : {}),
        });
        const names = (x: unknown) => ((x ?? []) as Array<{ displayName: string }>).map((u) => u.displayName);
        const people = goal as { assignees?: unknown; viewers?: unknown };
        return {
          saved: true,
          id: goal.id,
          goalId: goal.goalId,
          title: goal.title,
          assignedTo: names(people.assignees),
          viewers: names(people.viewers),
        };
      },
    ),
  );
}

function gradeResult(out: Awaited<ReturnType<McpManagerActions["grade"]>>) {
  return {
    saved: true,
    ...(out.unchanged ? { unchanged: true } : {}),
    report: out.report,
    goal: out.goalTitle,
    tier: out.verdict.tier,
    previousTier: out.verdict.changedFrom,
    note: out.verdict.note || null,
    period: out.verdict.periodKey,
  };
}
