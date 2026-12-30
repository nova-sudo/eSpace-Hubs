/**
 * The eSpace Hubs MCP server: one McpServer per request (the transport is
 * stateless), bound to the caller's principal: read tools over the user's
 * own goals, health, evidence, snapshots, notifications and past cycles;
 * analysis and AI agent tools (analysis-tools.ts); and, for a write token,
 * tools that edit goals and log readings and evidence.
 *
 * Every tool call writes one `mcp.tool_call` audit row (tool name, outcome,
 * duration, client) — never the arguments or the result.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import type { AuditInput } from "../../lib/audit.js";
import { HttpError } from "../../middleware/error-handler.js";
import { primaryRole } from "../../lib/user-roles.js";
import { AgentBudget, type McpAgents } from "./agents.js";
import { registerAgentTools, registerAnalysisPrompts, registerAnalysisTools } from "./analysis-tools.js";
import { livePlan } from "../completion-plan/plan.js";
import type { McpData } from "./data.js";
import { cardMeta, registerCards, resultMeta } from "./cards.js";
import { checkReading, loggingGuide } from "./logging.js";
import { logTarget, partArg } from "./parts.js";
import { canReadTeam, managesTeam } from "./team-access.js";
import type { McpPrincipal } from "./tokens.js";
import {
  addGoal,
  buildImportTree,
  checkContextKeys,
  evidenceId,
  findGoal,
  newGoalId,
  removeGoal,
  updateGoal,
  type ImportObjective,
} from "./tree-edit.js";
import { targetStandings } from "./standing.js";
import { goalText, goalsText, healthText, nextText } from "./text.js";
import { goalDetailView, goalHealthView, goalListView, whatsNext } from "./views.js";
import { pictureOf } from "./open-file.js";
import { registerManagerReadTools } from "./manager-read-tools.js";
import { registerFormTools } from "./form-tools.js";
import { registerProcessTools } from "./process-tools.js";
import { registerLogReadTools, registerLogWriteTools } from "./log-tools.js";
import { registerReviewReadTools, registerReviewWriteTools } from "./review-tools.js";
import { registerTrackerTools } from "./tracker-tools.js";
import { registerClaimReadTools, registerClaimWriteTools } from "./claim-tools.js";
import { registerLinkTool, registerSetupTools } from "./setup-tools.js";
import { registerWorkflowPrompts } from "./workflow-prompts.js";
import { registerManagerActionTools } from "./manager-action-tools.js";
import { registerManagerPolicyTools } from "./manager-policy-tools.js";
import { registerManagerNoteTools } from "./manager-note-tools.js";
import type { McpManagerActions } from "./manager-actions.js";
import { canWriteTeam } from "./team-access.js";
import type { McpWrites } from "./writes.js";

export const MCP_SERVER_NAME = "espace-hubs";
export const MCP_SERVER_VERSION = "0.1.0";

const INSTRUCTIONS = `eSpace Hubs tracks a person's performance goals for the current review cycle.
Goals are objectives (L1) that hold measurable goals (L2). Each goal has a tracker spec, logged entries,
and a tier: not_achieved, achieved, over_achieved or role_model.
A result's text field is a ready report of it: answer from that when no card is shown.
Start with whats_next to see what needs attention, goal_health for every goal's status, and get_goal for one goal in depth.
To analyze: gap_to_next_tier (what the next tier needs, or which goals are closest to one), compare_goals (two to four goals side by side), check_goal_plan (weights, dates, missing trackers),
progress_report (weekly trends) and compare_cycles (against an archived cycle). The AI tools analyze_goals,
grade_goal_tier and grade_pr run the app's own agents; they save nothing and are limited per hour.
To set up a goal's tracker: preview_tracker (from the goal analyst, or "Build my own" from the user's own
description or plan document), show the preview, then save_tracker once the user agrees. Build-your-own
trackers wait for the manager's approval. A personal development plan (PDP) goal needs the user's plan document:
ask them to attach it and pass its text, or let them upload it in open_tracker_setup.
If their goals are in Zoho, offer to read them there with your browser tools, in the browser where they are signed in.
Unless a tool says otherwise, data belongs to the signed-in user. With a read-and-write token you can also add, edit, import and delete goals,
save and remove trackers, log entries (get_goal's howToLog.logWith names the tool: record_reading,
update_checklist, or get_period then fill_period for plans), star evidence and answer a goal's context questions.
To undo: list_entries then delete_entry, unstar_evidence, remove_from_plan; read the exact item first, and remove only what the user asked for.
When a goal can't be logged, read get_goal's howToLog: needs names what its setup is missing (a runbook link, an environment, a repo, labels) and
update_tracker_settings saves it; parts are the scorecard parts logged by hand (pass part); claims is what the user can ask their manager
to confirm with add_claim (on-call cover, hours saved, preventive actions, an explanation, a defect that wasn't theirs). place_link finds where a pasted
link belongs. hand_over_goal says someone else judges a goal, or takes it back.
Files go with a goal's period through open_file_picker. add_snapshot_note writes on a saved week,
my_manager_notes shows what their manager shared, update_notification_settings mutes kinds or turns emails off.
import_goals archives the current goals under Past cycles first. my_grades shows the manager's grades;
acknowledge_grade marks one seen or disputes it. publish_to_github turns a plan's periods into GitHub issues
and github_status reads them back; unlink_github_issue and republish_github_issue fix a wrong link. Prompts onboard_me, check_and_fill, catch_up,
evidence_sweep and start_new_cycle run the common developer workflows.
For anything with several steps, start with open_process: it opens a guided process the user clicks through and can come back to.
connect = connect their tools, goals = add goals and analyze them, evidence = prepare evidence, plan = Goal Completion Plan.
Omit process when they ask how to start. Never ask for a password, token or key: tools are connected on the website.
For a manager who connected their team: list_approvals then decide_approval, list_grading_queue then
set_goal_grade or answer_grade_dispute, list_claims_to_confirm then decide_claim. list_tier_policies and set_tier_policy
hold the levels for a goal code, for the whole company. To assign a goal, call open_assign_goal with what the user already said;
without cards, use list_assignable_people, preview_shared_goal, assign_goal.
Those notify the report at once, so only save a decision the manager made themselves.
Prefer forms over asking the user to type: open_check_in (log what is owed, or one goal), open_goal_form (add or edit a goal),
open_tracker_setup (choose, preview and save trackers) and open_evidence_picker (star merged PRs). They need a read-and-write token.
Some tools show their result as an interactive card in chat apps that support it. When a card is shown, don't
repeat what is on it: add a one or two sentence takeaway, and let the user act with the card's buttons.
Confirm with the user before writing anything they did not ask for.`;

const MANAGER_INSTRUCTIONS = `
This user is a manager. For anything about their team or a person in it, start with team_overview (who needs
them first, and why), then team_member for one person and team_goal for one goal. waiting_on_me lists what is
waiting on them: disputed grades, approvals, claims to confirm, review packets and goals to judge.
For what someone actually delivered, use team_deliverables (each period with its files, notes and what is missing),
then team_open_file to read a file: answer from what it says, and give its link so the manager can see it too.
Never tell the manager to look for a file themselves before you have tried to open it.
add_report_note keeps a 1:1 note, private unless they say to share it. list_shared_goals then archive_shared_goal
retires a goal they assigned.
Team data is about other people: share it only with this user, and don't add it to their own goals.`;

const MANAGER_WITHOUT_ACCESS = `
This user is a manager, but this connection doesn't include their team. If they ask about it, tell them to
disconnect eSpace Hubs, connect it again and tick "Include my team".`;

/** What the assistant is told, with the manager part only for managers. */
export function instructionsFor(p: McpPrincipal): string {
  if (canReadTeam(p)) return INSTRUCTIONS + MANAGER_INSTRUCTIONS;
  return managesTeam(p.user) ? INSTRUCTIONS + MANAGER_WITHOUT_ACCESS : INSTRUCTIONS;
}

export interface McpCallMeta {
  clientName: string | null;
  ip: string | null;
  ua: string | null;
}

export interface McpServerOptions {
  now?: () => Date;
  /** Audit sink: the audit_log writer in production, a recorder in tests. */
  audit: (entry: AuditInput) => Promise<void>;
  /** Write layer; write tools are registered only with it AND a goals:write token. */
  writes?: McpWrites;
  /** The app's AI agents; the agent tools are registered only with them. */
  agents?: McpAgents;
  /** Manager actions; their tools need them AND team access (team-access.ts). */
  manager?: McpManagerActions;
  /** The biggest picture a result may carry (default: what chat apps accept). */
  maxImageBytes?: number;
  /** Per-token meter for agent calls (a shared default when omitted). */
  agentBudget?: AgentBudget;
}

const defaultAgentBudget = new AgentBudget();

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const;

/** Entries read to list everything submitted for one goal, the same cap the website uses. */
const GOAL_ENTRIES = 2000;
const ADDS = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } as const;
const CHANGES = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false } as const;

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.");
const priority = z.enum(["", "low", "medium", "high"]);

function json(value: unknown, meta: Record<string, unknown>): CallToolResult {
  const picture = pictureOf(value);
  return {
    content: [
      { type: "text", text: JSON.stringify(value, null, 2) },
      ...(picture ? [{ type: "image" as const, ...picture }] : []),
    ],
    _meta: meta,
  };
}

/**
 * Readable text first, for apps without cards; the same data follows for the
 * assistant and the card. Claude Code shows and reads only structuredContent,
 * so the text leads there as well.
 */
function readable(value: unknown, text: string, meta: Record<string, unknown>): CallToolResult {
  return {
    content: [{ type: "text", text }, { type: "text", text: JSON.stringify(value) }],
    structuredContent: { text, ...(value as Record<string, unknown>) },
    _meta: meta,
  };
}

function toolError(err: unknown): CallToolResult {
  const message =
    err instanceof HttpError
      ? err.message
      : err instanceof Error && err.name === "ZodError"
        ? "Invalid arguments."
        : "Something went wrong reading eSpace Hubs. Try again.";
  return { isError: true, content: [{ type: "text", text: message }] };
}

export function createMcpServer(
  principal: McpPrincipal,
  data: McpData,
  meta: McpCallMeta,
  options: McpServerOptions,
): McpServer {
  const now = options.now ?? (() => new Date());
  const audit = options.audit;
  const server = new McpServer(
    { name: MCP_SERVER_NAME, version: MCP_SERVER_VERSION },
    { instructions: instructionsFor(principal) },
  );

  registerCards(server);
  const canWrite = Boolean(options.writes) && principal.scopes.includes("goals:write");

  const teamWrite = Boolean(options.manager) && canWriteTeam(principal);

  /** Wrap a tool body with error mapping and the audit row. `text` adds a readable version of the result. */
  const run =
    <A, R = unknown>(tool: string, body: (args: A) => Promise<R>, text?: (result: R) => string) =>
    async (args: A): Promise<CallToolResult> => {
      const started = Date.now();
      let ok = true;
      try {
        const result = await body(args);
        const info = resultMeta({ write: canWrite, writeTeam: teamWrite }, now());
        return text ? readable(result, text(result), info) : json(result, info);
      } catch (err) {
        ok = false;
        return toolError(err);
      } finally {
        void audit({
          orgId: principal.orgId,
          actorUserId: principal.userId,
          actorRole: primaryRole(principal.user),
          action: "mcp.tool_call",
          targetType: "mcp_tool",
          targetId: tool,
          before: null,
          after: {
            ok,
            ms: Date.now() - started,
            client: meta.clientName,
            tokenId: principal.tokenId.toHexString(),
          },
          ip: meta.ip,
          ua: meta.ua,
        });
      }
    };

  /**
   * Saved weeks for automatic goals' values. Extra detail, so a failed read
   * only leaves it out. Three years, because listSnapshots orders week keys
   * as text ("W52-2025" before "W02-2026"): fewer could miss January.
   */
  const readings = () => data.listSnapshots(principal, 160).catch(() => []);

  server.registerTool(
    "list_goals",
    {
      title: "List goals",
      description:
        "The user's goal tree for the current cycle: objectives with their goals, weights, priorities and dates. Shared goals assigned by a manager are listed separately.",
      inputSchema: {
        include_shared: z.boolean().default(true).describe("Include goals a manager assigned."),
      },
      annotations: READ_ONLY,
      _meta: cardMeta("goals"),
    },
    run("list_goals", async ({ include_shared }: { include_shared: boolean }) => {
      const [tree, health] = await Promise.all([data.goalTree(principal), data.goalHealth(principal)]);
      return goalListView(tree, include_shared, health);
    }, goalsText),
  );

  server.registerTool(
    "goal_health",
    {
      title: "Goal health",
      description:
        "How far along every goal is: status (behind, not logged, needs setup, no tracker, up to date, automatic, exceeding, delegated) with the reason, periods logged, missing and still to come, days left, latest automatic value, the number against its target (target: on track, behind, met, over the limit) and current tier, plus totals.",
      inputSchema: {},
      annotations: READ_ONLY,
      _meta: cardMeta("goal-health"),
    },
    run("goal_health", async () => {
      const [health, tree, snapshots] = await Promise.all([
        data.goalHealth(principal), data.goalTree(principal), readings(),
      ]);
      return goalHealthView(health, tree, snapshots, now(), await targetStandings(data, principal, tree, snapshots, now()));
    }, healthText),
  );

  server.registerTool(
    "whats_next",
    {
      title: "What's next",
      description:
        "A short prioritized list of what to do now: late and coming actions of the user's completion plan (kind plan, with their actionId), then missed entries, then goals ending within 14 days with something still open, then goals that need setup, and unread notifications. A goal that is fully logged or measured automatically is left out. plan says whether they have a completion plan and how far it is.",
      inputSchema: {
        limit: z.number().int().min(1).max(25).default(8).describe("Most actions to return."),
      },
      annotations: READ_ONLY,
      _meta: cardMeta("whats-next"),
    },
    run("whats_next", async ({ limit }: { limit: number }) => {
      const [health, tree, unread, guided] = await Promise.all([
        data.goalHealth(principal),
        data.goalTree(principal),
        data.countUnreadNotifications(principal),
        data.guided?.(principal) ?? {},
      ]);
      return whatsNext({ health, tree, plan: livePlan(guided, tree), unreadNotifications: unread, now: now(), limit });
    }, nextText),
  );

  server.registerTool(
    "get_goal",
    {
      title: "Get goal",
      description:
        "One goal in depth: its definition and rubric, tracker spec, tier criteria, what was submitted in each period (submissions: values, evidence, notes and files, newest first), the AI and manager verdicts, and howToLog (what a reading looks like, the goal's context questions, needs: what is missing from its setup, parts: a scorecard's hand-logged parts, claims: what the user can have their manager confirm), and claims already made. Use an id from list_goals or goal_health.",
      inputSchema: {
        goal_id: z.string().min(1).max(200).describe("The goal's id."),
      },
      annotations: READ_ONLY,
      _meta: cardMeta("goal"),
    },
    run("get_goal", async ({ goal_id }: { goal_id: string }) => {
      const [detail, spec, entries, files, health, tree, snapshots, answers, claims] = await Promise.all([
        data.goalDetail(principal, goal_id),
        data.goalSpec(principal, goal_id),
        data.goalInputs(principal, goal_id, GOAL_ENTRIES),
        data.goalFiles(principal, goal_id),
        data.goalHealth(principal),
        data.goalTree(principal),
        readings(),
        data.goalContextAnswers(principal, goal_id),
        data.claims?.(principal, goal_id) ?? [],
      ]);
      return goalDetailView({ detail, spec, entries, files, health, tree, snapshots, now: now(), answers, claims });
    }, goalText),
  );

  server.registerTool(
    "list_evidence",
    {
      title: "List evidence",
      description:
        "Work the user starred as evidence (merged PRs, tickets, reviews), newest first, with their impact notes.",
      inputSchema: {
        limit: z.number().int().min(1).max(200).default(50),
      },
      annotations: READ_ONLY,
    },
    run("list_evidence", async ({ limit }: { limit: number }) => ({
      evidence: await data.listEvidence(principal, limit),
    })),
  );

  server.registerTool(
    "list_snapshots",
    {
      title: "List snapshots",
      description:
        "Weekly snapshots, newest first: headline delivery metrics and per-goal readings for each week.",
      inputSchema: {
        limit: z.number().int().min(1).max(52).default(12).describe("Number of weeks."),
      },
      annotations: READ_ONLY,
    },
    run("list_snapshots", async ({ limit }: { limit: number }) => ({
      snapshots: await data.listSnapshots(principal, limit),
    })),
  );

  server.registerTool(
    "list_notifications",
    {
      title: "List notifications",
      description: "The user's notifications (nudges, approvals, grades), newest first.",
      inputSchema: {
        unread_only: z.boolean().default(true),
        limit: z.number().int().min(1).max(100).default(20),
      },
      annotations: READ_ONLY,
      _meta: cardMeta("notifications"),
    },
    run(
      "list_notifications",
      async ({ unread_only, limit }: { unread_only: boolean; limit: number }) => ({
        notifications: await data.listNotifications(principal, unread_only, limit),
      }),
    ),
  );

  server.registerTool(
    "list_past_cycles",
    {
      title: "List past cycles",
      description: "Archived goal cycles (previous years or imports), newest first.",
      inputSchema: {},
      annotations: READ_ONLY,
    },
    run("list_past_cycles", async () => ({ cycles: await data.listPastCycles(principal) })),
  );

  registerAnalysisTools(server, principal, data, run, now);
  if (options.agents) {
    registerAgentTools(server, principal, data, options.agents, options.agentBudget ?? defaultAgentBudget, run, now);
  }
  registerAnalysisPrompts(server);

  registerLogReadTools(server, principal, data, run, now);
  registerReviewReadTools(server, principal, data, run);
  registerClaimReadTools(server, principal, data, run);
  if (data.team) registerManagerReadTools(server, principal, data.team, run, options.maxImageBytes);
  const writes = options.writes;
  registerTrackerTools(server, principal, data, run, {
    agents: options.agents,
    budget: options.agentBudget ?? defaultAgentBudget,
    writes,
  });
  if (writes && canWrite) {
    registerWorkflowPrompts(server);
    registerWriteTools(server, principal, data, writes, run, now);
    registerLinkTool(server, principal, data, run);
    registerSetupTools(server, principal, data, writes, run);
    registerClaimWriteTools(server, principal, data, writes, run);
    registerFormTools(server, principal, data, writes, run, now);
    registerProcessTools(server, principal, data, writes, run, now);
  }

  if (options.manager) {
    registerManagerNoteTools(server, principal, run, options.manager);
    registerManagerPolicyTools(server, principal, run, { actions: options.manager, now });
    registerManagerActionTools(server, principal, run, {
      actions: options.manager,
      agents: options.agents,
      budget: options.agentBudget ?? defaultAgentBudget,
      now,
    });
  }

  server.registerPrompt(
    "weekly_check_in",
    {
      title: "Weekly check-in",
      description: "Walk through this week's goals: what needs a reading, what is behind, and what to log.",
    },
    () => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: [
              "Run my weekly eSpace Hubs check-in.",
              "1. Call whats_next and goal_health.",
              "2. For each goal that is behind or has nothing logged, call get_goal and read howToLog.",
              "3. Call open_check_in so I can fill in this week's values in the form. If the form isn't shown, ask me for each value, one goal at a time, and save it with the tool howToLog.logWith names (record_reading, update_checklist, or get_period then fill_period for plans).",
              "4. Call open_evidence_picker with days: 7 so I can star this week's merged PRs.",
              "5. Finish with a short summary of what changed and what is still behind.",
              "If my token is read-only, skip the saving steps and just tell me what to log on the website.",
            ].join("\n"),
          },
        },
      ],
    }),
  );

  return server;
}

type Run = <A>(tool: string, body: (args: A) => Promise<unknown>) => (args: A) => Promise<CallToolResult>;

function registerWriteTools(
  server: McpServer,
  principal: McpPrincipal,
  data: McpData,
  writes: McpWrites,
  run: Run,
  now: () => Date,
): void {
  const goalFields = {
    description: z.string().max(8_000).optional(),
    rubric: z.string().max(8_000).optional(),
    code: z.string().max(200).optional(),
    category: z.string().max(200).optional(),
    weightage: z.number().min(0).max(100).optional().describe("Weight within its parent, 0-100."),
  };
  const l2Fields = {
    priority: priority.optional(),
    start_date: isoDay.optional(),
    due_date: isoDay.optional(),
  };
  type Fields = {
    description?: string; rubric?: string; code?: string; category?: string; weightage?: number;
    priority?: "" | "low" | "medium" | "high"; start_date?: string; due_date?: string; title?: string;
  };
  const toFields = (a: Fields) => ({
    title: a.title,
    description: a.description,
    rubric: a.rubric,
    code: a.code,
    category: a.category,
    weightage: a.weightage,
    priority: a.priority,
    startDate: a.start_date,
    dueDate: a.due_date,
  });

  server.registerTool(
    "create_goal",
    {
      title: "Create goal",
      description:
        "Add an objective, or a goal under an objective (pass parent_id, an objective id from list_goals). The new goal has no tracker until one is set up (preview_tracker, then save_tracker).",
      inputSchema: {
        title: z.string().trim().min(1).max(1000),
        parent_id: z.string().max(200).optional().describe("Objective id. Omit to create an objective."),
        ...goalFields,
        ...l2Fields,
      },
      annotations: ADDS,
    },
    run("create_goal", (args: Fields & { title: string; parent_id?: string }) =>
      writes.editTree(principal, (l1s) => {
        const id = newGoalId(now());
        const out = addGoal(l1s, { ...toFields(args), title: args.title, parentId: args.parent_id }, id);
        return {
          l1s: out.l1s,
          result: { created: out.level, id: out.id, title: args.title },
          audit: { action: "goals.upsert", targetId: out.id, before: null, after: { op: "create", level: out.level } },
        };
      }),
    ),
  );

  server.registerTool(
    "update_goal",
    {
      title: "Update goal",
      description:
        "Change an objective's or goal's title, description, rubric, code, category, weight, priority or dates. Only the fields you pass change. Shared goals from a manager can't be edited.",
      inputSchema: {
        goal_id: z.string().min(1).max(200),
        title: z.string().trim().min(1).max(1000).optional(),
        ...goalFields,
        ...l2Fields,
      },
      annotations: CHANGES,
    },
    run("update_goal", ({ goal_id, ...rest }: Fields & { goal_id: string }) =>
      writes.editTree(principal, (l1s) => {
        const out = updateGoal(l1s, goal_id, toFields(rest));
        return {
          l1s: out.l1s,
          result: { updated: out.level, id: goal_id, changed: Object.keys(out.before) },
          audit: { action: "goals.upsert", targetId: goal_id, before: out.before, after: { op: "update", level: out.level } },
        };
      }),
    ),
  );

  server.registerTool(
    "record_reading",
    {
      title: "Record reading",
      description:
        "Log a value on a goal's tracker for today or a past date. Call get_goal first: its howToLog says which tool logs the goal and what value it takes (amount to add, a 1-5 score, text, { baseline, current }, a YYYY-MM-DD day for a date log, or an incident object). Checklists use update_checklist and plans use fill_period. On a scorecard, pass part for the one logged by hand.",
      inputSchema: {
        goal_id: z.string().min(1).max(200),
        part: partArg,
        value: z.union([
          z.number(),
          z.string().max(8_000),
          z.object({ baseline: z.number(), current: z.number() }),
          z.record(z.string(), z.unknown()).describe("An incident: { severity, downtime?, rca?, ... } or { deliverables }."),
        ]),
        note: z.string().max(2_000).optional().describe("Only words the user gave for a note. Leave it out otherwise."),
        date: isoDay.optional().describe("The day this reading is for. Defaults to now."),
      },
      annotations: ADDS,
    },
    run(
      "record_reading",
      async (args: { goal_id: string; part?: string | number; value: unknown; note?: string; date?: string }) => {
        const tree = await data.goalTree(principal);
        const goal = findGoal([...tree.l1s, ...tree.assigned], args.goal_id);
        if (!goal) throw new HttpError(404, "not_found", "No goal with that id. Use list_goals to find it.");
        const target = logTarget(await data.goalSpec(principal, args.goal_id), args.goal_id, args.part);
        const value = checkReading(loggingGuide(target.spec), args.value);
        const at = now();
        const ts = args.date ? new Date(`${args.date}T12:00:00.000Z`) : at;
        if (ts.getTime() > at.getTime() + 24 * 60 * 60 * 1000) {
          throw new HttpError(400, "validation_error", "A reading can't be for a future date.");
        }
        const saved = await writes.appendReading(principal, {
          goalId: target.goalId,
          value,
          note: args.note?.trim() || null,
          ts,
        });
        return { saved: true, id: saved.id, goal: goal.title, ...(target.part ? { part: target.part } : {}), value, for: ts.toISOString() };
      },
    ),
  );

  server.registerTool(
    "log_evidence",
    {
      title: "Log evidence",
      description:
        "Star a merged PR, a ticket or a review as evidence for the review cycle, with an optional impact note. Starring the same ref again updates its note.",
      inputSchema: {
        kind: z.enum(["merged-pr", "ticket", "review"]),
        ref: z.string().trim().min(1).max(256).describe('Display reference, e.g. "!456" or "PROJ-42".'),
        title: z.string().trim().min(1).max(1000),
        date: z.string().max(64).optional().describe("When it happened, as you'd show it."),
        impact: z.string().max(4_000).optional().describe("What it achieved."),
      },
      annotations: ADDS,
    },
    run(
      "log_evidence",
      async (args: { kind: "merged-pr" | "ticket" | "review"; ref: string; title: string; date?: string; impact?: string }) => {
        const id = evidenceId(args.kind, args.ref);
        const out = await writes.upsertEvidence(principal, {
          id,
          kind: args.kind,
          ref: args.ref,
          title: args.title,
          date: args.date ?? now().toISOString().slice(0, 10),
          impact: args.impact?.trim() ?? "",
        });
        return { saved: true, id, created: out.created };
      },
    ),
  );

  registerLogWriteTools(server, principal, data, writes, run, now);
  registerReviewWriteTools(server, principal, data, writes, run);

  const REMOVES = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false } as const;
  const importGoal = z.object({
    title: z.string().trim().min(1).max(1000),
    ...goalFields,
    ...l2Fields,
  });
  type ImportGoalArgs = Fields & { title: string };
  const defined = (o: ImportGoalArgs) =>
    Object.fromEntries(Object.entries(toFields(o)).filter(([, v]) => v !== undefined)) as Omit<ImportObjective, "title">;
  const toImport = (o: ImportGoalArgs & { goals?: ImportGoalArgs[] }): ImportObjective => ({
    ...defined(o),
    title: o.title,
    goals: (o.goals ?? []).map((g) => ({ ...defined(g), title: g.title })),
  });

  server.registerTool(
    "import_goals",
    {
      title: "Import goals",
      description:
        "Replace the whole goal tree with a new one (objectives, each with its goals), e.g. from the user's review-system text. The current goals are archived under Past cycles first, with their grades, so pass archive_label (e.g. \"2026 cycle\") when there are any. Trackers don't carry over: set them up after with preview_tracker. Confirm with the user before replacing.",
      inputSchema: {
        objectives: z
          .array(importGoal.extend({ goals: z.array(importGoal).max(50).optional() }))
          .min(1)
          .max(50),
        archive_label: z.string().trim().min(1).max(200).optional().describe("Name for the archived current goals."),
      },
      annotations: REMOVES,
    },
    run(
      "import_goals",
      async (args: { objectives: Array<ImportGoalArgs & { goals?: ImportGoalArgs[] }>; archive_label?: string }) => {
        const current = await data.goalTree(principal);
        const existing = current.l1s.length;
        if (existing > 0 && !args.archive_label) {
          throw new HttpError(
            400,
            "archive_label_required",
            `This replaces your ${existing} current objective(s). Pass archive_label (e.g. "2026 cycle") so they are kept under Past cycles.`,
          );
        }
        const at = now();
        const l1s = buildImportTree(args.objectives.map(toImport), () => newGoalId(at));
        const out = await writes.replaceTree(principal, l1s, existing > 0 ? args.archive_label! : null);
        return {
          imported: true,
          objectives: l1s.map((o) => ({ id: o.id, title: o.title, goals: o.l2s.map((g) => ({ id: g.id, title: g.title })) })),
          archived: out.archived ? args.archive_label : null,
          ...(existing > 0 && !out.archived ? { warning: "The old goals were replaced but the archive could not be written." } : {}),
          next: "Set up a tracker for each goal: the set_up_my_trackers prompt, or preview_tracker and save_tracker.",
        };
      },
    ),
  );

  server.registerTool(
    "delete_goal",
    {
      title: "Delete goal",
      description:
        "Delete one goal, or an objective with all its goals. Its tracker and logged entries are not deleted but no longer show. Confirm with the user first; this can't be undone from here.",
      inputSchema: { goal_id: z.string().min(1).max(200) },
      annotations: REMOVES,
    },
    run("delete_goal", ({ goal_id }: { goal_id: string }) =>
      writes.editTree(principal, (l1s) => {
        const out = removeGoal(l1s, goal_id);
        return {
          l1s: out.l1s,
          result: { deleted: out.level, id: goal_id, title: out.removed.title, goalsRemoved: out.removed.goals },
          audit: { action: "goals.upsert", targetId: goal_id, before: out.removed, after: { op: "delete", level: out.level } },
        };
      }),
    ),
  );

  server.registerTool(
    "remove_tracker",
    {
      title: "Remove tracker",
      description:
        "Remove a goal's tracker so it can be set up again. The goal and its logged entries stay. Confirm with the user first.",
      inputSchema: { goal_id: z.string().min(1).max(200) },
      annotations: REMOVES,
    },
    run("remove_tracker", async ({ goal_id }: { goal_id: string }) => {
      if (goal_id.startsWith("asg_")) {
        throw new HttpError(403, "assigned_goal_readonly", "Shared goals are set by your manager and can't be changed here.");
      }
      const tree = await data.goalTree(principal);
      const goal = findGoal(tree.l1s, goal_id);
      if (!goal) throw new HttpError(404, "not_found", "No goal with that id. Use list_goals to find it.");
      const out = await writes.removeTracker(principal, goal_id);
      if (!out.deleted) throw new HttpError(404, "no_tracker", "This goal has no tracker.");
      return { removed: true, goalId: goal_id, goal: goal.title };
    }),
  );

  server.registerTool(
    "answer_goal_context",
    {
      title: "Answer goal context",
      description:
        "Answer a goal's context questions (the ids are in get_goal's howToLog.contextQuestions). Pass null to clear an answer.",
      inputSchema: {
        goal_id: z.string().min(1).max(200),
        answers: z.record(
          z.string().min(1).max(200),
          z.union([z.string().max(8_000), z.number(), z.boolean(), z.array(z.string().max(2_000)).max(200), z.null()]),
        ),
      },
      annotations: CHANGES,
    },
    run(
      "answer_goal_context",
      async ({ goal_id, answers }: { goal_id: string; answers: Record<string, unknown> }) => {
        const keys = Object.keys(answers);
        if (keys.length === 0) throw new HttpError(400, "validation_error", "No answers given.");
        checkContextKeys(await data.goalSpec(principal, goal_id), keys);
        await writes.putContext(principal, goal_id, answers);
        return { saved: true, goalId: goal_id, answered: keys };
      },
    ),
  );
}
