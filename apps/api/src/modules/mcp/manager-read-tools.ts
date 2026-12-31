/**
 * The manager's read tools: the team at a glance, one person, one of their
 * goals, and what is waiting on the manager. Registered only when the
 * token has team access and the user is a manager; every call checks again
 * and reaches a person only through `resolveTeamReport`.
 */

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { DEFAULT_ENGAGEMENT } from "../../db/types.js";
import { isDocumentUploadAllowed } from "../../lib/ai-document-policy.js";
import { HttpError } from "../../middleware/error-handler.js";
import { cardMeta } from "./cards.js";
import { openFile } from "./open-file.js";
import { assertTeamAccess, canReadTeam, resolveTeamReport } from "./team-access.js";
import type { TeamData } from "./team-data.js";
import { deliverablesUrl, teamDeliverablesView, teamGoalView, teamMemberView, teamOverviewView, waitingView } from "./team-views.js";
import type { McpPrincipal } from "./tokens.js";

type Run = <A>(tool: string, body: (args: A) => Promise<unknown>) => (args: A) => Promise<CallToolResult>;

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const;
const TREND_WEEKS = 12;
const personId = z.string().min(1).max(64).describe("The person's id from team_overview.");

export function registerManagerReadTools(
  server: McpServer,
  principal: McpPrincipal,
  team: TeamData,
  run: Run,
  maxImageBytes?: number,
): void {
  if (!canReadTeam(principal)) return;

  const board = async () => {
    assertTeamAccess(principal);
    const reports = await team.reports(principal);
    const [health, approvals] = await Promise.all([
      Promise.all(reports.map((r) => team.health(principal, r))),
      team.pendingApprovals(principal),
    ]);
    return { health, approvals };
  };
  const report = (id: string) => resolveTeamReport(principal, id, { findUser: team.findUser });

  server.registerTool(
    "team_overview",
    {
      title: "Team overview",
      description:
        "For managers: every direct report, whoever needs you first, with why (disputed grades, trackers to approve, new review packets, goals behind), goal counts, last check-in and grading progress. Start here for any question about the team, then team_member for one person.",
      inputSchema: {},
      annotations: READ_ONLY,
      _meta: cardMeta("team-overview"),
    },
    run("team_overview", async () => {
      const [{ health, approvals }, progress] = await Promise.all([board(), team.gradingProgress(principal)]);
      return teamOverviewView(health, approvals, progress);
    }),
  );

  server.registerTool(
    "team_member",
    {
      title: "Team member",
      description:
        "For managers: one direct report's goals by objective, each with its status, reason, logging record and grade, plus their 12-week trend. Use an id from team_overview.",
      inputSchema: { user_id: personId },
      annotations: READ_ONLY,
      _meta: cardMeta("team-member"),
    },
    run("team_member", async ({ user_id }: { user_id: string }) => {
      const user = await report(user_id);
      const [health, approvals, trend] = await Promise.all([
        team.health(principal, user),
        team.pendingApprovals(principal),
        team.trend(principal, user, TREND_WEEKS),
      ]);
      return teamMemberView(health, approvals, trend);
    }),
  );

  server.registerTool(
    "team_goal",
    {
      title: "Team member's goal",
      description:
        "For managers: one goal of a direct report in depth: what it measures, tier criteria, readings by period, evidence, the AI's tier with its reasoning, your grade, their response and the grade history. Ids come from team_member or waiting_on_me. For the files and work they handed in, use team_deliverables.",
      inputSchema: { user_id: personId, goal_id: z.string().min(1).max(200) },
      annotations: READ_ONLY,
      _meta: cardMeta("team-goal"),
    },
    run("team_goal", async ({ user_id, goal_id }: { user_id: string; goal_id: string }) => {
      const user = await report(user_id);
      const [detail, grades, approvals] = await Promise.all([
        team.goalDetail(principal, user, goal_id),
        team.gradeHistory(principal, user, goal_id),
        team.pendingApprovals(principal),
      ]);
      return teamGoalView(user, detail, grades, approvals);
    }),
  );

  server.registerTool(
    "team_deliverables",
    {
      title: "What they delivered",
      description:
        "For managers: what a direct report handed in for one goal, period by period, newest first: the attached files (with ids and links), what they wrote, what the plan asked for, and what is late or missing. Use it whenever the question is what someone actually did or delivered. Read a file's contents with team_open_file.",
      inputSchema: { user_id: personId, goal_id: z.string().min(1).max(200) },
      annotations: READ_ONLY,
      _meta: cardMeta("team-deliverables"),
    },
    run("team_deliverables", async ({ user_id, goal_id }: { user_id: string; goal_id: string }) => {
      const user = await report(user_id);
      return teamDeliverablesView(user, await team.deliverables(principal, user, goal_id));
    }),
  );

  server.registerTool(
    "team_open_file",
    {
      title: "Open their file",
      description:
        "For managers: opens one file a direct report attached and gives you its text (PDF, Word, Excel, CSV, plain text) or the picture itself. File ids come from team_deliverables. Say what the file shows and give its link. When it can't be read here, say so and give the link.",
      inputSchema: { user_id: personId, file_id: z.string().min(1).max(64).describe("The file's id from team_deliverables.") },
      annotations: READ_ONLY,
    },
    run("team_open_file", async ({ user_id, file_id }: { user_id: string; file_id: string }) => {
      const user = await report(user_id);
      const found = await team.file(principal, user, file_id);
      if (!found) throw new HttpError(404, "not_found", "No such file. Get the ids from team_deliverables.");
      const link = deliverablesUrl(user_id, found.file.goalId, found.file.id);
      // The same rule as sending a plan document: some clients' work may not go to an AI provider.
      if (!isDocumentUploadAllowed(user.engagement ?? DEFAULT_ENGAGEMENT)) {
        const { id, name, size, uploadedAt } = found.file;
        return {
          file: { id, name, size, uploadedAt }, readable: false, link,
          note: "Files from this person's engagement can't be sent to an AI. The manager can open it with the link.",
        };
      }
      return Object.assign(await openFile(found.file, found.bytes, { maxImageBytes }), { link });
    }),
  );

  server.registerTool(
    "waiting_on_me",
    {
      title: "Waiting on me",
      description:
        "For managers: everything waiting on you across the team: disputed grades, trackers to approve, review packets you haven't opened, claims to confirm (answer them with list_claims_to_confirm), and goals handed to you to judge, longest wait first.",
      inputSchema: {},
      annotations: READ_ONLY,
      _meta: cardMeta("waiting-on-me"),
    },
    run("waiting_on_me", async () => {
      const [{ health, approvals }, claims] = await Promise.all([board(), team.claims?.(principal) ?? []]);
      return waitingView(health, approvals, claims);
    }),
  );
}
