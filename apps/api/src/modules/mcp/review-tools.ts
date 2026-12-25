/**
 * Grades, notifications and GitHub issues from an assistant: read my
 * manager's grades and acknowledge or dispute one, mark notifications read,
 * and publish plan periods as GitHub issues (and read their status back).
 * Each goes through the same service as the website's route.
 */

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { ALL_NOTIFICATION_KINDS, type NotificationKind } from "../../db/types.js";
import { isMutableKind, UNMUTABLE_NOTIFICATION_KINDS, type ResolvedNotificationPrefs } from "../../lib/notifications.js";
import { HttpError } from "../../middleware/error-handler.js";
import { repoSchema } from "../github-links/schemas.js";
import { cardMeta } from "./cards.js";
import type { GoalTreeView, McpData, MyGradesView } from "./data.js";
import type { McpPrincipal } from "./tokens.js";
import { findGoal } from "./tree-edit.js";
import type { McpWrites } from "./writes.js";

type Run = <A>(tool: string, body: (args: A) => Promise<unknown>) => (args: A) => Promise<CallToolResult>;

/** What a saved week keeps (snapshots/controller.ts). */
const MAX_NOTE = 8_000;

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

const settingsView = ({ email, muted }: ResolvedNotificationPrefs) => ({
  email,
  muted: muted.filter(isMutableKind),
  canMute: ALL_NOTIFICATION_KINDS.filter((k) => isMutableKind(k) && !muted.includes(k)),
  alwaysOn: UNMUTABLE_NOTIFICATION_KINDS,
});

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

  const managerNotes = data.managerNotes?.bind(data);
  if (managerNotes) {
    server.registerTool(
      "my_manager_notes",
      {
        title: "Notes from my manager",
        description:
          "The 1:1 notes the user's manager shared with them, newest first, in the manager's words. For grades and their comments use my_grades. The user can't answer a note here.",
        inputSchema: {},
        annotations: READ_ONLY,
      },
      run("my_manager_notes", async () => ({
        notes: (await managerNotes(principal)).map((n) => ({ from: n.managerName, note: n.body, date: n.createdAt, updated: n.updatedAt })),
      })),
    );
  }

  const reviewPackets = data.reviewPackets?.bind(data);
  if (reviewPackets) {
    server.registerTool(
      "my_review_packets",
      {
        title: "Reviews I sent",
        description:
          "The review packets the user has sent to their manager, newest first: when, how many goals, and who can read it. Sending one happens on the website's Evidence page.",
        inputSchema: {},
        annotations: READ_ONLY,
      },
      run("my_review_packets", async () => ({ packets: await reviewPackets(principal) })),
    );
  }

  const prefs = data.notificationPrefs?.bind(data);
  if (prefs) {
    server.registerTool(
      "notification_settings",
      {
        title: "Notification settings",
        description:
          "What the user is notified about: whether emails are on, which kinds are muted, and which kinds can't be muted because someone waits for them. A muted kind reaches neither the inbox nor email.",
        inputSchema: {},
        annotations: READ_ONLY,
      },
      run("notification_settings", async () => settingsView(await prefs(principal))),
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

  const setPrefs = writes.setNotificationPrefs?.bind(writes);
  if (setPrefs) {
    const kinds = z.array(z.enum(ALL_NOTIFICATION_KINDS as unknown as [NotificationKind, ...NotificationKind[]])).max(64).optional();
    server.registerTool(
      "update_notification_settings",
      {
        title: "Change notification settings",
        description:
          "Mute or unmute kinds of notification, or turn all emails off or on. Muting a kind stops it in the inbox and by email; there is no way to stop only the email of one kind, so say that when the user asks for it. Kinds are in notification_settings, and list_notifications gives the kind of a notification the user means.",
        inputSchema: { mute: kinds, unmute: kinds, email: z.boolean().optional().describe("false turns off every email; the inbox keeps working.") },
        annotations: CHANGES,
      },
      run("update_notification_settings", async ({ mute = [], unmute = [], email }: { mute?: NotificationKind[]; unmute?: NotificationKind[]; email?: boolean }) => {
        if (mute.length + unmute.length === 0 && email === undefined) {
          throw new HttpError(400, "validation_error", "Say what to mute or unmute, or whether emails are on.");
        }
        const fixed = mute.filter((k) => !isMutableKind(k));
        if (fixed.length > 0) {
          throw new HttpError(400, "validation_error", `Can't be muted, because someone waits for the user to act: ${fixed.join(", ")}.`);
        }
        const saved = await setPrefs(principal, (now) => ({
          muted: [...now.muted, ...mute].filter((k) => !unmute.includes(k)),
          email,
        }));
        return { saved: true, ...settingsView(saved) };
      }),
    );
  }

  const noteSnapshot = writes.noteSnapshot?.bind(writes);
  if (noteSnapshot) {
    server.registerTool(
      "add_snapshot_note",
      {
        title: "Note on a weekly snapshot",
        description:
          'Add a note to a saved week, under the note it already has (week as in list_snapshots, for example "W48-2026"). Set replace: true only when the user wants the old note gone or reworded. A week with no snapshot yet has nowhere to keep a note: it is saved when the user opens the dashboard or presses "Snapshot now".',
        inputSchema: {
          week: z.string().trim().min(1).max(16),
          note: z.string().trim().min(1).max(MAX_NOTE),
          replace: z.boolean().optional(),
        },
        annotations: { ...CHANGES, destructiveHint: true, idempotentHint: false },
      },
      run("add_snapshot_note", async ({ week, note, replace }: { week: string; note: string; replace?: boolean }) => {
        const saved = await noteSnapshot(principal, week, (current) => {
          const next = replace || !current.trim() ? note : `${current.trimEnd()}\n${note}`;
          if (next.length > MAX_NOTE) throw new HttpError(400, "validation_error", `A week's note holds ${MAX_NOTE} characters, and this one would be longer.`);
          return next;
        });
        return { saved: true, ...saved };
      }),
    );
  }

  const linkId = z.string().min(1).max(64).describe("issue.linkId from github_status.");
  const unlink = writes.unlinkIssue?.bind(writes);
  if (unlink) {
    server.registerTool(
      "unlink_github_issue",
      {
        title: "Unlink a GitHub issue",
        description:
          "Stop following the GitHub issue of one plan period. The issue stays open or closed on GitHub, and readings it already logged stay. The period can be published again later.",
        inputSchema: { link_id: linkId },
        annotations: { ...CHANGES, destructiveHint: true, idempotentHint: false },
      },
      run("unlink_github_issue", async ({ link_id }: { link_id: string }) => ({ unlinked: true, issue: await unlink(principal, link_id) })),
    );
  }

  const republish = writes.republishIssue?.bind(writes);
  if (republish) {
    server.registerTool(
      "republish_github_issue",
      {
        title: "Publish a period again on GitHub",
        description:
          "Create a new GitHub issue for one plan period in the same repo, and follow it in place of the old one: for an issue that was deleted or moved, or a plan that changed after publishing. The old issue is not closed.",
        inputSchema: { link_id: linkId },
        annotations: { ...PUBLISHES, destructiveHint: true, idempotentHint: false },
      },
      run("republish_github_issue", async ({ link_id }: { link_id: string }) => ({ published: true, issue: await republish(principal, link_id) })),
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
