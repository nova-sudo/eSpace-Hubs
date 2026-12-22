/**
 * Grades, notifications and GitHub issues from an assistant: read my
 * manager's grades and acknowledge or dispute one, mark notifications read,
 * and publish plan periods as GitHub issues (and read their status back).
 * Each goes through the same service as the website's route.
 */

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { HttpError } from "../../middleware/error-handler.js";
import { repoSchema } from "../github-links/schemas.js";
import { cardMeta } from "./cards.js";
import type { GoalTreeView, McpData, MyGradesView } from "./data.js";
import type { McpPrincipal } from "./tokens.js";
import { findGoal } from "./tree-edit.js";
import type { McpWrites } from "./writes.js";

type Run = <A>(tool: string, body: (args: A) => Promise<unknown>) => (args: A) => Promise<CallToolResult>;

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const;
const CHANGES = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const PUBLISHES = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true } as const;

async function knownGoal(data: McpData, principal: McpPrincipal, goalId: string) {
  const tree = await data.goalTree(principal);
  const goal = findGoal([...tree.l1s, ...tree.assigned], goalId);
  if (!goal) throw new HttpError(404, "not_found", "No goal with that id. Use list_goals to find it.");
  return goal;
}

/** Grades with each goal's title; null when the goal is no longer in the tree. */
export function gradesView(view: MyGradesView, tree: GoalTreeView) {
  const goals = [...tree.l1s, ...tree.assigned];
  return {
    ...view,
    grades: view.grades.map((g) => ({ ...g, title: findGoal(goals, g.goalId)?.title ?? null })),
  };
}

export function registerReviewReadTools(server: McpServer, principal: McpPrincipal, data: McpData, run: Run): void {
  const myGrades = data.myGrades?.bind(data);
  if (myGrades) {
    server.registerTool(
      "my_grades",
      {
        title: "My manager grades",
        description:
          "The grades my manager gave on my goals (the review of record), with whether I acknowledged or disputed each. Pass goal_id for one goal's full grade history.",
        inputSchema: { goal_id: z.string().min(1).max(200).optional() },
        annotations: READ_ONLY,
        _meta: cardMeta("grades"),
      },
      run("my_grades", async ({ goal_id }: { goal_id?: string }) => {
        const [view, tree] = await Promise.all([myGrades(principal, goal_id ?? null), data.goalTree(principal)]);
        return gradesView(view, tree);
      }),
    );
  }

  const githubStatus = data.githubStatus?.bind(data);
  if (githubStatus) {
    server.registerTool(
      "github_status",
      {
        title: "GitHub issue status",
        description:
          "For plan periods published as GitHub issues: each issue's state, linked PRs, the reading and grade for the period, and gaps flagged (e.g. issue closed but nothing logged). Omit goal_id for every goal.",
        inputSchema: { goal_id: z.string().min(1).max(200).optional() },
        annotations: READ_ONLY,
      },
      run("github_status", async ({ goal_id }: { goal_id?: string }) => ({
        goals: await githubStatus(principal, goal_id ?? null),
      })),
    );
  }
}

export function registerReviewWriteTools(
  server: McpServer,
  principal: McpPrincipal,
  data: McpData,
  writes: McpWrites,
  run: Run,
): void {
  const ack = writes.acknowledgeGrade?.bind(writes);
  if (ack) {
    server.registerTool(
      "acknowledge_grade",
      {
        title: "Acknowledge or dispute a grade",
        description:
          "Mark my manager's current grade on a goal as seen, or dispute it with a note (disagree: true). A new dispute notifies the manager. Confirm the wording of a dispute with the user first.",
        inputSchema: {
          goal_id: z.string().min(1).max(200),
          disagree: z.boolean().default(false),
          note: z.string().max(2_000).optional().describe("Why I disagree. Kept only with disagree."),
        },
        annotations: CHANGES,
      },
      run("acknowledge_grade", async (args: { goal_id: string; disagree: boolean; note?: string }) => {
        const goal = await knownGoal(data, principal, args.goal_id);
        const note = args.disagree ? (args.note ?? "").trim() : "";
        if (args.disagree && !note) {
          throw new HttpError(400, "validation_error", "Say why in note when disputing a grade.");
        }
        const verdict = await ack(principal, args.goal_id, { disagree: args.disagree, note });
        return { saved: true, goal: goal.title, disputed: args.disagree, grade: verdict };
      }),
    );
  }

  const markRead = writes.markNotificationsRead?.bind(writes);
  if (markRead) {
    server.registerTool(
      "mark_notifications_read",
      {
        title: "Mark notifications read",
        description: "Mark notifications read: the ids from list_notifications, or all of them with all: true.",
        inputSchema: {
          ids: z.array(z.string().min(1).max(64)).max(100).optional(),
          all: z.boolean().default(false),
        },
        annotations: CHANGES,
      },
      run("mark_notifications_read", async ({ ids, all }: { ids?: string[]; all: boolean }) => {
        if (!all && (!ids || ids.length === 0)) {
          throw new HttpError(400, "validation_error", "Pass ids, or all: true.");
        }
        const marked = await markRead(principal, all ? null : ids!);
        return { marked, unread: await data.countUnreadNotifications(principal) };
      }),
    );
  }

  const publish = writes.publishToGithub?.bind(writes);
  if (publish) {
    server.registerTool(
      "publish_to_github",
      {
        title: "Publish plan to GitHub",
        description:
          "Create one GitHub issue per period of a plan tracker, in a repo the user names, with their connected GitHub account. Closing an issue as completed later logs the period. Already-published periods are skipped. Pass periods (numbers from get_period) to publish only some. Confirm the repo with the user first: this writes to GitHub.",
        inputSchema: {
          goal_id: z.string().min(1).max(200),
          repo: z.string().min(3).max(200).describe('"owner/name" or a github.com URL.'),
          periods: z.array(z.number().int().min(1).max(1000)).max(60).optional(),
        },
        annotations: PUBLISHES,
      },
      run("publish_to_github", async (args: { goal_id: string; repo: string; periods?: number[] }) => {
        const goal = await knownGoal(data, principal, args.goal_id);
        const bare = args.repo
          .trim()
          .replace(/^https?:\/\/(www\.)?github\.com\//i, "")
          .replace(/\.git$/i, "")
          .replace(/\/+$/, "");
        const parsed = repoSchema.safeParse(bare);
        if (!parsed.success) {
          throw new HttpError(400, "validation_error", 'Name the repo as "owner/name" or its github.com URL.');
        }
        const out = await publish(
          principal,
          args.goal_id,
          parsed.data,
          args.periods?.map((n) => n - 1),
        );
        return {
          goal: goal.title,
          repo: parsed.data,
          created: out.created,
          adopted: out.adopted,
          skipped: out.skipped,
          ...(out.remaining > 0 ? { remaining: out.remaining, note: "GitHub rate-limited the run. Call again later for the rest." } : {}),
          issues: out.links,
        };
      }),
    );
  }
}
