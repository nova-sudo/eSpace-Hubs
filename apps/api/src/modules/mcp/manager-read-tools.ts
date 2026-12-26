/**
 * The manager's read tools: the team at a glance, one person, one of their
 * goals, and what is waiting on the manager. Registered only when the
 * token has team access and the user is a manager; every call checks again
 * and reaches a person only through `resolveTeamReport`.
 */

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { cardMeta } from "./cards.js";
import { assertTeamAccess, canReadTeam, resolveTeamReport } from "./team-access.js";
import type { TeamData } from "./team-data.js";
import { teamGoalView, teamMemberView, teamOverviewView, waitingView } from "./team-views.js";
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
        "For managers: one goal of a direct report in depth: what it measures, tier criteria, readings by period, evidence, the AI's tier with its reasoning, your grade, their response and the grade history. Ids come from team_member or waiting_on_me.",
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
