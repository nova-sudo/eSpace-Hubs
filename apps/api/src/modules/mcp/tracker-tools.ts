/**
 * Tracker setup from an assistant: preview_tracker shows what a goal's
 * tracker would be (from the goal analyst, the "Build my own" composer, or
 * an edited spec) without saving; save_tracker saves one through the
 * website's own save path (validation, locked ladders, the approval gate
 * for build-your-own trackers, audit).
 */

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { isAssignedGoalId } from "@espace-devhub/shared/goal-specs";
import { HttpError } from "../../middleware/error-handler.js";
import { AgentBudget, type McpAgents } from "./agents.js";
import { cardOnlyMeta } from "./cards.js";
import type { McpData } from "./data.js";
import { MAX_CARD_DOCUMENT_BYTES } from "./form-model.js";
import { canUsePlanDocument, isDevelopmentPlan, PLAN_DOCUMENT_TYPES } from "./plan-goal.js";
import type { McpPrincipal } from "./tokens.js";
import { checkTrackerSpec, trackerPreview } from "./trackers.js";
import type { McpWrites } from "./writes.js";

type Run = <A>(tool: string, body: (args: A) => Promise<unknown>) => (args: A) => Promise<CallToolResult>;

const PREVIEW = { readOnlyHint: true, destructiveHint: false, openWorldHint: true } as const;
const SAVES = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false } as const;

/** Parsing is free but not cheap; metered apart from the AI calls. */
const documentReads = new AgentBudget(30, 60 * 60 * 1000, "Reading documents");

const specInput = z
  .record(z.string(), z.unknown())
  .describe("A tracker spec, as preview_tracker returned it (edits allowed).");

interface OwnGoal {
  id: string;
  title: string;
  description: string;
  rubric: string;
  l1Title: string;
}

/** One of the caller's own goals (L2), or a clear error. */
export async function ownGoal(data: McpData, principal: McpPrincipal, goalId: string): Promise<OwnGoal> {
  if (isAssignedGoalId(goalId)) {
    throw new HttpError(
      403,
      "assigned_goal_readonly",
      "This goal was shared with you; its tracker can only be changed by the person who shared it.",
    );
  }
  const tree = await data.goalTree(principal);
  for (const l1 of tree.l1s) {
    for (const l2 of l1.l2s ?? []) {
      if (l2.id === goalId) {
        return { id: l2.id, title: l2.title, description: l2.description ?? "", rubric: l2.rubric ?? "", l1Title: l1.title };
      }
    }
  }
  if (tree.l1s.some((l1) => l1.id === goalId)) {
    throw new HttpError(400, "validation_error", "That is an objective. Trackers belong to the goals under it.");
  }
  throw new HttpError(404, "not_found", "No goal with that id. Use list_goals to find it.");
}

export function registerTrackerTools(
  server: McpServer,
  principal: McpPrincipal,
  data: McpData,
  run: Run,
  deps: { agents?: McpAgents; budget: AgentBudget; writes?: McpWrites },
): void {
  const budgetKey = principal.tokenId.toHexString();
  const { agents, budget } = deps;

  server.registerTool(
    "preview_tracker",
    {
      title: "Preview tracker",
      description: [
        "Preview the tracker for one goal without saving it: how to log, cadence, target, tier criteria, the plan's periods and any context questions.",
        'mode "analyze" runs the goal analyst on the goal\'s title and description and picks the best tracker type (automatic from GitHub/GitLab/Jira, a counter, a score, a checklist and so on).',
        'mode "describe" runs the "Build my own" composer on what the user wants tracked (description, and the text of their plan document if they have one); it makes a build-your-own tracker that needs their manager\'s approval.',
        'A personal development plan (PDP) goal always needs the plan document: ask the user to attach it, read it, and pass its full text as document_text with mode "describe".',
        'mode "check" checks an edited spec (no AI call).',
        "Show the preview to the user, then call save_tracker with the returned spec once they agree.",
      ].join(" "),
      inputSchema: {
        goal_id: z.string().min(1).max(200),
        mode: z.enum(["analyze", "describe", "check"]),
        description: z
          .string()
          .min(3)
          .max(2_000)
          .optional()
          .describe('For "describe": what to track, in the user\'s words.'),
        document_text: z
          .string()
          .min(1)
          .max(20_000)
          .optional()
          .describe('For "describe": the text of the plan document (e.g. a PDP), when there is one.'),
        not_my_plan: z
          .boolean()
          .default(false)
          .describe("Only when the user says this goal isn't their own development plan: skips the need for its document."),
        spec: specInput.optional().describe('For "check": the spec to check.'),
      },
      annotations: PREVIEW,
    },
    run(
      "preview_tracker",
      async (args: {
        goal_id: string;
        mode: "analyze" | "describe" | "check";
        description?: string;
        document_text?: string;
        not_my_plan: boolean;
        spec?: Record<string, unknown>;
      }) => {
        const goal = await ownGoal(data, principal, args.goal_id);
        let spec: Record<string, unknown>;
        let notes: string[] = [];
        let seeded = false;

        if (args.mode === "check") {
          if (!args.spec) throw new HttpError(400, "validation_error", 'mode "check" needs spec.');
          const checked = checkTrackerSpec(goal.id, args.spec);
          if (!checked.ok) return { goalId: goal.id, valid: false, errors: checked.errors };
          spec = checked.spec;
        } else {
          if (!agents) {
            throw new HttpError(503, "ai_unconfigured", "The AI agents aren't available on this server.");
          }
          const documentText = args.mode === "describe" ? args.document_text?.trim() : undefined;
          if (!documentText && !args.not_my_plan && isDevelopmentPlan(goal.title) && canUsePlanDocument(principal.user)) {
            throw new HttpError(
              400,
              "plan_document_required",
              `"${goal.title}" is a development plan, so its tracker is built from the plan document itself. Ask the user to attach it (${PLAN_DOCUMENT_TYPES}), then call preview_tracker with mode "describe" and its full text in document_text. open_tracker_setup also lets them upload it.`,
            );
          }
          if (args.mode === "describe") {
            const description = args.description?.trim() || (documentText ? `Track my plan for "${goal.title}".` : "");
            if (description.length < 3) {
              throw new HttpError(400, "validation_error", 'mode "describe" needs a description or document_text.');
            }
            budget.spend(budgetKey);
            const out = await agents.compose(
              { orgId: principal.orgId, userId: principal.userId },
              {
                goalId: goal.id,
                goalTitle: goal.title,
                description,
                ...(documentText ? { documentText } : {}),
              },
            );
            spec = out.spec;
            notes = out.unrepresented;
            seeded = out.seeded;
          } else {
            budget.spend(budgetKey);
            const text = [goal.description, goal.rubric].map((s) => s.trim()).filter(Boolean).join("\n\n");
            const [res] = await agents.classify([
              {
                id: goal.id,
                title: goal.title,
                ...(text ? { description: text.slice(0, 8_000) } : {}),
                parentL1Title: goal.l1Title,
                kind: "L2",
              },
            ]);
            if (!res || "error" in res) {
              throw new HttpError(502, "ai_failed", `The goal analyst couldn't suggest a tracker: ${res && "error" in res ? res.error : "no result"}.`);
            }
            const checked = checkTrackerSpec(goal.id, res.spec);
            if (!checked.ok) {
              throw new HttpError(502, "ai_failed", "The goal analyst returned a tracker that doesn't pass validation. Try again.");
            }
            spec = checked.spec;
          }
        }

        const current = await data.goalSpec(principal, goal.id);
        return {
          goalId: goal.id,
          goal: goal.title,
          saved: false,
          valid: true,
          replaces: current ? { kind: trackerPreview(current).kind, widget: current.widget ?? null } : null,
          preview: trackerPreview(spec),
          ...(notes.length ? { notCovered: notes } : {}),
          ...(seeded ? { seeded: true } : {}),
          spec,
          next: "Show the user this preview. If they agree (or after edits checked with mode \"check\"), call save_tracker with goal_id and this spec.",
        };
      },
    ),
  );

  server.registerTool(
    "read_plan_document",
    {
      title: "Read plan document",
      description: `The text of a plan document (${PLAN_DOCUMENT_TYPES}) the user picked in the tracker setup card. Nothing is stored. If the user attached the file in the chat instead, read it yourself and pass its text to preview_tracker.`,
      inputSchema: {
        filename: z.string().trim().min(1).max(300),
        content_base64: z.string().min(1).max(Math.ceil(MAX_CARD_DOCUMENT_BYTES / 3) * 4),
      },
      annotations: { ...PREVIEW, openWorldHint: false },
      _meta: cardOnlyMeta(),
    },
    run("read_plan_document", async (args: { filename: string; content_base64: string }) => {
      if (!agents) throw new HttpError(503, "ai_unconfigured", "The AI agents aren't available on this server.");
      if (!canUsePlanDocument(principal.user)) {
        throw new HttpError(
          403,
          "document_upload_not_permitted",
          "Attaching documents isn't available for your account. Describe how you want to track this goal instead.",
        );
      }
      documentReads.spend(budgetKey);
      const doc = await agents.readDocument({ bytes: Buffer.from(args.content_base64, "base64"), filename: args.filename });
      return { filename: args.filename, ...doc };
    }),
  );

  server.registerPrompt(
    "set_up_my_trackers",
    {
      title: "Set up my trackers",
      description: "Walk through the goals with no tracker and set each one up, previewing before saving.",
    },
    () => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: [
              "Help me set up trackers for my eSpace Hubs goals.",
              "1. If open_tracker_setup is available, call it: it lists the goals with no tracker and lets me choose, preview and save in the form. Do the steps below only if the form isn't shown.",
              "2. Call goal_health, and for each goal with no tracker ask me whether to let the analyst pick one, or to build my own from a description or my plan document. For my personal development plan (PDP) goal, always ask me to attach the plan document and build the tracker from it.",
              '3. Call preview_tracker (mode "analyze" or "describe") and show me the preview in plain words: how I log it, how often, the target and the tier criteria.',
              '4. If I want changes, edit the spec and re-check it with preview_tracker mode "check".',
              "5. Only when I say yes, call save_tracker. Then answer any context questions with answer_goal_context, and tell me if it waits for my manager's approval.",
            ].join("\n"),
          },
        },
      ],
    }),
  );

  const writes = deps.writes;
  if (!writes || !principal.scopes.includes("goals:write")) return;

  server.registerTool(
    "save_tracker",
    {
      title: "Save tracker",
      description:
        "Save a goal's tracker, replacing the current one. Pass the spec from preview_tracker (edits allowed): it is checked the same way the website checks it. A build-your-own tracker is sent to the user's manager (or the org's admins when there is no manager) and stays pending until approved. Only save what the user agreed to.",
      inputSchema: {
        goal_id: z.string().min(1).max(200),
        spec: specInput,
      },
      annotations: SAVES,
    },
    run("save_tracker", async ({ goal_id, spec }: { goal_id: string; spec: Record<string, unknown> }) => {
      const goal = await ownGoal(data, principal, goal_id);
      const checked = checkTrackerSpec(goal.id, spec);
      if (!checked.ok) {
        throw new HttpError(400, "validation_error", `The tracker didn't pass validation: ${checked.errors.join("; ")}`);
      }
      const saved = await writes.saveTracker(principal, goal.id, checked.spec);
      const preview = trackerPreview(saved.spec);
      const status = typeof saved.approval?.status === "string" ? saved.approval.status : null;
      const nextSteps: string[] = [];
      if (preview.contextQuestions.length > 0) {
        nextSteps.push("Answer the tracker's context questions with answer_goal_context.");
      }
      if (status === "pending") {
        nextSteps.push(
          saved.sentTo?.scope === "admins"
            ? "It waits for an org admin's approval (no active manager on file)."
            : `It waits for ${saved.sentTo?.name ?? "the manager"}'s approval.`,
        );
      } else {
        nextSteps.push("It is live: get_goal shows how to log it.");
      }
      return {
        saved: true,
        goalId: goal.id,
        goal: goal.title,
        replaced: saved.replaced,
        tracker: preview.kind ?? preview.widget,
        approval: status,
        ...(saved.sentTo ? { sentTo: saved.sentTo } : {}),
        contextQuestions: preview.contextQuestions,
        next: nextSteps.join(" "),
      };
    }),
  );
}
