/**
 * A manager's own upkeep from an assistant: the 1:1 notes they keep on a
 * report, and archiving a shared goal they created. The website's rules apply
 * (manager/report-surfaces.ts, assigned-goals): a manager reaches only their
 * direct reports, and only notes and goals they wrote.
 */

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { CAPABILITIES } from "@espace-devhub/shared/capabilities";
import { z } from "zod";
import { effectiveCapabilities } from "../../lib/user-roles.js";
import { HttpError } from "../../middleware/error-handler.js";
import type { NoteJson } from "../manager/report-surfaces.js";
import type { McpManagerActions } from "./manager-actions.js";
import { canReadTeam, canWriteTeam } from "./team-access.js";
import type { McpPrincipal } from "./tokens.js";

type Run = <A>(tool: string, body: (args: A) => Promise<unknown>) => (args: A) => Promise<CallToolResult>;

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const;
const ADDS = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } as const;
const REPLACES = { ...ADDS, destructiveHint: true } as const;

const userId = z.string().min(1).max(64).describe("The report's id from team_overview.");
const noteId = z.string().min(1).max(64).describe("The note's id from list_report_notes.");
const body = z.string().trim().min(1).max(10_000);
const shared = z
  .boolean()
  .describe("true lets the report read it on their own dashboard. Only when the manager said to share it.");

const visibility = (share: boolean): NoteJson["visibility"] => (share ? "shared-with-report" : "private");
const noteView = (n: NoteJson) => ({
  id: n.id, note: n.body, sharedWithReport: n.visibility === "shared-with-report", createdAt: n.createdAt, updatedAt: n.updatedAt,
});

export function registerManagerNoteTools(server: McpServer, principal: McpPrincipal, run: Run, actions: McpManagerActions): void {
  if (!canReadTeam(principal)) return;
  const canAssign = effectiveCapabilities(principal.user).has(CAPABILITIES.ASSIGNED_GOALS_MANAGE);

  server.registerTool(
    "list_report_notes",
    {
      title: "My notes on a report",
      description:
        "The 1:1 notes the manager wrote about one of their reports, newest first, and whether each is shared with them. Private notes are for the manager only: never repeat one in anything the report will read.",
      inputSchema: { user_id: userId },
      annotations: READ_ONLY,
    },
    run("list_report_notes", async ({ user_id }: { user_id: string }) => {
      const { report, notes } = await actions.notes(principal, user_id);
      return { report, notes: notes.map(noteView) };
    }),
  );

  if (canAssign) {
    server.registerTool(
      "list_shared_goals",
      {
        title: "Goals I shared",
        description: "The active goals the manager created and assigned to people, with how many people have each. To assign a new one use open_assign_goal.",
        inputSchema: {},
        annotations: READ_ONLY,
      },
      run("list_shared_goals", async () => ({ goals: await actions.sharedGoals(principal) })),
    );
  }

  if (!canWriteTeam(principal)) return;

  server.registerTool(
    "add_report_note",
    {
      title: "Add a 1:1 note",
      description:
        "Keep a note about one report, for the next 1:1 for example. It is private to the manager unless share is true. Write it in the manager's own words.",
      inputSchema: { user_id: userId, note: body, share: shared.default(false) },
      annotations: ADDS,
    },
    run("add_report_note", async (args: { user_id: string; note: string; share: boolean }) => {
      const out = await actions.saveNote(principal, args.user_id, null, { body: args.note, visibility: visibility(args.share) });
      return { saved: true, report: out.report, note: noteView(out.note) };
    }),
  );

  server.registerTool(
    "update_report_note",
    {
      title: "Change a 1:1 note",
      description: "Reword one of the manager's notes on a report, or share it or make it private again. Pass only what changes.",
      inputSchema: { user_id: userId, note_id: noteId, note: body.optional(), share: shared.optional() },
      annotations: REPLACES,
    },
    run("update_report_note", async (args: { user_id: string; note_id: string; note?: string; share?: boolean }) => {
      if (args.note === undefined && args.share === undefined) throw new HttpError(400, "validation_error", "Say what to change.");
      const out = await actions.saveNote(principal, args.user_id, args.note_id, {
        ...(args.note !== undefined ? { body: args.note } : {}),
        ...(args.share !== undefined ? { visibility: visibility(args.share) } : {}),
      });
      return { saved: true, report: out.report, note: noteView(out.note) };
    }),
  );

  server.registerTool(
    "delete_report_note",
    {
      title: "Delete a 1:1 note",
      description: "Delete one of the manager's notes on a report. It can't be undone.",
      inputSchema: { user_id: userId, note_id: noteId },
      annotations: REPLACES,
    },
    run("delete_report_note", async (args: { user_id: string; note_id: string }) => ({
      deleted: true,
      ...(await actions.removeNote(principal, args.user_id, args.note_id)),
    })),
  );

  if (!canAssign) return;
  server.registerTool(
    "archive_shared_goal",
    {
      title: "Archive a shared goal",
      description:
        "Take a goal the manager shared off everyone's goals (id from list_shared_goals). What people logged on it is kept, but they can no longer see or fill it, and it can't be brought back from here.",
      inputSchema: { shared_goal_id: z.string().min(1).max(64) },
      annotations: REPLACES,
    },
    run("archive_shared_goal", async ({ shared_goal_id }: { shared_goal_id: string }) => ({
      archived: true,
      ...(await actions.archiveSharedGoal(principal, shared_goal_id)),
    })),
  );
}
