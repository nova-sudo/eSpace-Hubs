/**
 * The eSpace Hubs MCP server: one McpServer per request (the transport is
 * stateless), bound to the caller's principal. Phase 1 exposes read-only
 * tools over the user's own goals, health, evidence, snapshots,
 * notifications and past cycles.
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
import type { McpData } from "./data.js";
import type { McpPrincipal } from "./tokens.js";
import { goalHealthView, goalListView, whatsNext } from "./views.js";

export const MCP_SERVER_NAME = "espace-hubs";
export const MCP_SERVER_VERSION = "0.1.0";

const INSTRUCTIONS = `eSpace Hubs tracks a person's performance goals for the current review cycle.
Goals are objectives (L1) that hold measurable goals (L2). Each goal has a tracker spec, logged entries,
and a tier: not_achieved, achieved, over_achieved or role_model.
Start with whats_next to see what needs attention, goal_health for every goal's status, and get_goal for one goal in depth.
All data belongs to the signed-in user; these tools only read it.`;

export interface McpCallMeta {
  clientName: string | null;
  ip: string | null;
  ua: string | null;
}

export interface McpServerOptions {
  now?: () => Date;
  /** Audit sink: the audit_log writer in production, a recorder in tests. */
  audit: (entry: AuditInput) => Promise<void>;
}

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const;

function json(value: unknown): CallToolResult {
  return { content: [{ type: "text", text: JSON.stringify(value, null, 2) }] };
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
    { instructions: INSTRUCTIONS },
  );

  /** Wrap a tool body with error mapping and the audit row. */
  const run =
    <A>(tool: string, body: (args: A) => Promise<unknown>) =>
    async (args: A): Promise<CallToolResult> => {
      const started = Date.now();
      let ok = true;
      try {
        return json(await body(args));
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
    },
    run("list_goals", async ({ include_shared }: { include_shared: boolean }) =>
      goalListView(await data.goalTree(principal), include_shared),
    ),
  );

  server.registerTool(
    "goal_health",
    {
      title: "Goal health",
      description:
        "Every goal's status (behind, not logged, needs setup, no tracker, on pace, automatic, exceeding) with the reason, entry count, last activity and current tier, plus a summary.",
      inputSchema: {},
      annotations: READ_ONLY,
    },
    run("goal_health", async () => goalHealthView(await data.goalHealth(principal))),
  );

  server.registerTool(
    "whats_next",
    {
      title: "What's next",
      description:
        "A short prioritized list of what to do now: goals that are behind or missing entries, goals due within 14 days or overdue, and unread notifications.",
      inputSchema: {
        limit: z.number().int().min(1).max(25).default(8).describe("Most actions to return."),
      },
      annotations: READ_ONLY,
    },
    run("whats_next", async ({ limit }: { limit: number }) => {
      const [health, tree, unread] = await Promise.all([
        data.goalHealth(principal),
        data.goalTree(principal),
        data.countUnreadNotifications(principal),
      ]);
      return whatsNext({ health, tree, unreadNotifications: unread, now: now(), limit });
    }),
  );

  server.registerTool(
    "get_goal",
    {
      title: "Get goal",
      description:
        "One goal in depth: its definition and rubric, tracker spec, tier criteria, recent entries grouped by period, and the AI and manager verdicts. Use an id from list_goals or goal_health.",
      inputSchema: {
        goal_id: z.string().min(1).max(200).describe("The goal's id."),
      },
      annotations: READ_ONLY,
    },
    run("get_goal", ({ goal_id }: { goal_id: string }) => data.goalDetail(principal, goal_id)),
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

  return server;
}
