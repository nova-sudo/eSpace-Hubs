/**
 * Logging for the trackers with a shape of their own: get_period and
 * fill_period for plans (COMPOSED), update_checklist for milestone
 * checklists. Entries land in goal_inputs exactly as the website's widgets
 * write them (see entries.ts), with `source: "mcp"`.
 */

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { HttpError } from "../../middleware/error-handler.js";
import type { McpData } from "./data.js";
import {
  applyChecklistEdit,
  asManagementEntry,
  checklistState,
  fillTimestamp,
  managementPlan,
  mergePeriodFill,
  periodForm,
  pickWindow,
  planGrid,
} from "./entries.js";
import type { McpPrincipal } from "./tokens.js";
import { findGoal } from "./tree-edit.js";
import type { McpWrites } from "./writes.js";

type Run = <A>(tool: string, body: (args: A) => Promise<unknown>) => (args: A) => Promise<CallToolResult>;

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const;
const ADDS = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } as const;

/** Entries read to rebuild a plan's grid or a checklist. */
const ENTRY_LIMIT = 500;

const periodArg = z
  .union([z.string().trim().min(1).max(64), z.number().int().min(1).max(400)])
  .optional()
  .describe('"current" (default), a period number from 1, a key like "2027-Q1", or a label like "Jan".');

const trackArg = z
  .enum(["own", "management"])
  .default("own")
  .describe('"management" is the team-facing half of a lead\'s plan, when it has one.');
type Track = "own" | "management";

async function goalAndSpec(data: McpData, principal: McpPrincipal, goalId: string) {
  const tree = await data.goalTree(principal);
  const goal = findGoal([...tree.l1s, ...tree.assigned], goalId);
  if (!goal) throw new HttpError(404, "not_found", "No goal with that id. Use list_goals to find it.");
  const spec = await data.goalSpec(principal, goalId);
  if (!spec) {
    throw new HttpError(400, "no_tracker", "This goal has no tracker yet. Set one up with preview_tracker and save_tracker.");
  }
  return { goal, spec };
}

/** A build-your-own tracker is live only once approved. */
function assertLive(spec: Record<string, unknown>): void {
  const status = (spec.approval as { status?: unknown } | undefined)?.status;
  if (status === "pending") {
    throw new HttpError(409, "awaiting_approval", "This tracker is waiting for approval. It can be filled once it's approved.");
  }
  if (status === "rejected") {
    throw new HttpError(409, "tracker_rejected", "This tracker was sent back. Revise it with preview_tracker and save_tracker first.");
  }
}

export function registerLogReadTools(server: McpServer, principal: McpPrincipal, data: McpData, run: Run, now: () => Date): void {
  server.registerTool(
    "get_period",
    {
      title: "Get plan period",
      description:
        "For a goal whose tracker is a plan: the plan's periods with what is filled or owed, and one period's form (title, what it asks, fields with their kinds and options) plus what is already saved for it. Use before fill_period.",
      inputSchema: { goal_id: z.string().min(1).max(200), period: periodArg, track: trackArg },
      annotations: READ_ONLY,
    },
    run("get_period", async ({ goal_id, period, track }: { goal_id: string; period?: string | number; track: Track }) => {
      const { goal, spec: whole } = await goalAndSpec(data, principal, goal_id);
      const all = await data.goalInputs(principal, goal_id, ENTRY_LIMIT);
      const at = now().getTime();
      const { spec, entries } =
        track === "management" ? managementPlan(whole, all, at) : { spec: whole, entries: all };
      const grid = planGrid(spec, entries, at);
      const idx = pickWindow(grid, period);
      const form = periodForm(spec, grid, idx, entries);
      const owed = grid.windows.filter((w) => w.state === "owed");
      return {
        goal: goal.title,
        track,
        hasManagementHalf: Boolean((whole.composed as { management?: unknown } | undefined)?.management),
        cadence: grid.cadence,
        approval: (spec.approval as { status?: unknown } | undefined)?.status ?? null,
        periods: grid.windows.map((w) => ({ number: w.number, key: w.key, label: w.label, state: w.state })),
        owed: owed.map((w) => w.number),
        period: {
          number: form.window?.number ?? null,
          key: form.periodKey,
          label: form.window?.label ?? null,
          dates: form.window ? { start: form.window.start, end: form.window.end } : null,
          state: form.window?.state ?? (form.saved ? "filled" : "open"),
          title: form.title,
          asks: form.prompt,
          dueAt: form.dueAt,
          detail: form.detail,
        },
        fields: form.fields.map((f) => ({
          ...f,
          value: form.values[f.id] ?? null,
          evidence: form.evidence[f.id] ?? null,
        })),
        saved: form.saved,
      };
    }),
  );
}

export function registerLogWriteTools(
  server: McpServer,
  principal: McpPrincipal,
  data: McpData,
  writes: McpWrites,
  run: Run,
  now: () => Date,
): void {
  server.registerTool(
    "fill_period",
    {
      title: "Fill plan period",
      description:
        "Save values and evidence for one period of a plan tracker (default: the current period). Pass only what changes: it merges with what the period already holds. values and evidence are keyed by field id (or label) from get_period; null clears one. Past periods can be back-filled; future ones can't.",
      inputSchema: {
        goal_id: z.string().min(1).max(200),
        period: periodArg,
        track: trackArg,
        values: z
          .record(z.string().min(1).max(200), z.union([z.string().max(8_000), z.number(), z.boolean(), z.null()]))
          .default({}),
        evidence: z
          .record(z.string().min(1).max(200), z.union([z.string().max(4_000), z.null()]))
          .default({})
          .describe("What backs each value: a link, a PR, a doc name."),
        note: z.string().max(2_000).optional(),
      },
      annotations: ADDS,
    },
    run(
      "fill_period",
      async (args: {
        goal_id: string;
        period?: string | number;
        track: Track;
        values: Record<string, unknown>;
        evidence: Record<string, string | null>;
        note?: string;
      }) => {
        const { goal, spec: whole } = await goalAndSpec(data, principal, args.goal_id);
        assertLive(whole);
        const all = await data.goalInputs(principal, args.goal_id, ENTRY_LIMIT);
        const at = now().getTime();
        const { spec, entries } =
          args.track === "management" ? managementPlan(whole, all, at) : { spec: whole, entries: all };
        const grid = planGrid(spec, entries, at);
        const idx = pickWindow(grid, args.period);
        const form = periodForm(spec, grid, idx, entries);
        const ts = fillTimestamp(form.window, at);
        const { value, changed } = mergePeriodFill(form, args.values, args.evidence);
        const saved = await writes.appendReading(principal, {
          goalId: args.goal_id,
          value: args.track === "management" ? asManagementEntry(value) : value,
          note: args.note?.trim() || null,
          ts,
        });
        const missing = form.fields
          .filter((f) => !f.optional && !f.automatic)
          .filter((f) => {
            const v = (value.values as Record<string, unknown>)[f.id];
            return v === undefined || v === null || v === "" || v === false;
          })
          .map((f) => f.label);
        return {
          saved: true,
          id: saved.id,
          goal: goal.title,
          period: form.window ? { number: form.window.number, key: form.window.key, label: form.window.label } : null,
          changed,
          stillEmpty: missing,
        };
      },
    ),
  );

  server.registerTool(
    "update_checklist",
    {
      title: "Update checklist",
      description:
        "For a milestone checklist tracker: tick, untick, add or remove items, or attach evidence to an item. Items match by id or label. A recurring checklist edits the current period's list.",
      inputSchema: {
        goal_id: z.string().min(1).max(200),
        check: z.array(z.string().min(1).max(500)).max(50).optional(),
        uncheck: z.array(z.string().min(1).max(500)).max(50).optional(),
        add: z.array(z.string().min(1).max(500)).max(50).optional(),
        remove: z.array(z.string().min(1).max(500)).max(50).optional(),
        evidence: z.record(z.string().min(1).max(500), z.string().max(4_000)).optional().describe("Item → evidence text; empty clears."),
      },
      annotations: ADDS,
    },
    run(
      "update_checklist",
      async (args: {
        goal_id: string;
        check?: string[];
        uncheck?: string[];
        add?: string[];
        remove?: string[];
        evidence?: Record<string, string>;
      }) => {
        const { goal, spec } = await goalAndSpec(data, principal, args.goal_id);
        if (spec.widget !== "MILESTONE" && spec.widget !== "RECURRING_MILESTONE") {
          throw new HttpError(400, "validation_error", "This goal's tracker isn't a checklist. Check get_goal's howToLog.");
        }
        const at = now();
        const [entries, answers] = await Promise.all([
          data.goalInputs(principal, args.goal_id, ENTRY_LIMIT),
          data.goalContextAnswers(principal, args.goal_id),
        ]);
        const state = checklistState(spec, entries, answers, at.getTime());
        const stamp = at.getTime();
        const { items, changed } = applyChecklistEdit(state.items, args, (i) => `m-${stamp + i}`);
        const value = state.periodKey ? { periodKey: state.periodKey, items } : { items };
        const saved = await writes.appendReading(principal, { goalId: args.goal_id, value, note: null, ts: at });
        return {
          saved: true,
          id: saved.id,
          goal: goal.title,
          ...(state.periodKey ? { period: state.periodKey } : {}),
          changed,
          done: items.filter((i) => i.done).length,
          total: items.length,
          items,
        };
      },
    ),
  );
}
