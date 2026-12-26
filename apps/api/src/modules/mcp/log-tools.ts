/**
 * Logging for the trackers with a shape of their own: get_period and
 * fill_period for plans (COMPOSED), update_checklist for milestone
 * checklists. Entries land in goal_inputs exactly as the website's widgets
 * write them (see entries.ts), with `source: "mcp"`.
 */

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { isAssignedGoalId } from "@espace-devhub/shared/goal-specs";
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
  periodGrid,
  pickWindow,
  planGrid,
} from "./entries.js";
import { AgentBudget } from "./agents.js";
import { cardMeta, cardOnlyMeta } from "./cards.js";
import { attachForm, MAX_CARD_DOCUMENT_BYTES } from "./form-model.js";
import { loggingGuide } from "./logging.js";
import { entryInWords } from "./submissions.js";
import { entriesOf, logTarget, partArg } from "./parts.js";
import type { McpPrincipal } from "./tokens.js";
import { findGoal } from "./tree-edit.js";
import type { McpWrites } from "./writes.js";

type Run = <A>(tool: string, body: (args: A) => Promise<unknown>) => (args: A) => Promise<CallToolResult>;

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const;
const ADDS = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } as const;

const REMOVES = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false } as const;

/** The website's own limit on uploads. */
const uploads = new AgentBudget(60, 60 * 60 * 1000, "Attaching files");

/** Every entry of a goal, the same cap the website uses. */
const ALL_ENTRIES = 2000;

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

async function goalOf(data: McpData, principal: McpPrincipal, goalId: string) {
  const tree = await data.goalTree(principal);
  const goal = findGoal([...tree.l1s, ...tree.assigned], goalId);
  if (!goal) throw new HttpError(404, "not_found", "No goal with that id. Use list_goals to find it.");
  return goal;
}

async function goalAndSpec(data: McpData, principal: McpPrincipal, goalId: string) {
  const goal = await goalOf(data, principal, goalId);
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
    "list_entries",
    {
      title: "List logged entries",
      description:
        "Every save on one goal, newest first, with its id, day, what it says and where it came from. Use it to find the entry a user wants to delete or correct; for what they submitted overall use get_goal.",
      inputSchema: { goal_id: z.string().min(1).max(200), limit: z.number().int().min(1).max(100).default(20) },
      annotations: READ_ONLY,
    },
    run("list_entries", async ({ goal_id, limit }: { goal_id: string; limit: number }) => {
      const goal = await goalOf(data, principal, goal_id);
      const [spec, entries] = await Promise.all([
        data.goalSpec(principal, goal_id),
        data.goalInputs(principal, goal_id, limit + 1),
      ]);
      return {
        goal: goal.title,
        canDelete: !isAssignedGoalId(goal_id),
        entries: entries.slice(0, limit).map((e) => ({ id: e.id, entry: entryInWords(spec, e), source: e.source })),
        more: entries.length > limit,
      };
    }),
  );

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

  const deleteEntry = writes.deleteEntry?.bind(writes);
  if (deleteEntry) {
    server.registerTool(
      "delete_entry",
      {
        title: "Delete a logged entry",
        description:
          "Delete one entry the user logged by mistake (ids from list_entries). It can't be undone. On a plan or a checklist each save holds the whole record, so deleting the newest brings back the one before it; to change one value use fill_period or update_checklist instead. To correct a reading, log the right one and delete the wrong one. Entries on a goal shared by a manager, or that came from GitHub, can't be deleted.",
        inputSchema: { goal_id: z.string().min(1).max(200), entry_id: z.string().min(1).max(64) },
        annotations: REMOVES,
      },
      run("delete_entry", async ({ goal_id, entry_id }: { goal_id: string; entry_id: string }) => {
        const goal = await goalOf(data, principal, goal_id);
        const [spec, entries] = await Promise.all([
          data.goalSpec(principal, goal_id),
          data.goalInputs(principal, goal_id, ALL_ENTRIES),
        ]);
        const entry = entries.find((e) => e.id === entry_id);
        if (entry?.source === "github") {
          throw new HttpError(409, "entry_from_github", "That entry came from a closed GitHub issue, so it can't be deleted here.");
        }
        if (!entry || !(await deleteEntry(principal, entry.goalId ?? goal_id, entry_id))) {
          throw new HttpError(404, "not_found", "No entry with that id on this goal. Use list_entries to find it.");
        }
        return { deleted: true, goal: goal.title, entry: entryInWords(spec, entry) };
      }),
    );
  }

  const attachFile = writes.attachFile?.bind(writes);
  if (attachFile) {
    /** The periods that can take a file: those that have begun. */
    const filePeriods = async (goalId: string) => {
      const { goal, spec } = await goalAndSpec(data, principal, goalId);
      assertLive(spec);
      const entries = await data.goalInputs(principal, goalId, ENTRY_LIMIT);
      const grid = periodGrid(spec, entries, now().getTime());
      const automatic = loggingGuide(spec).logWith === null || spec.widget === "SCORECARD";
      if (spec.widget !== "COMPOSED" && (automatic || !grid.periodic)) {
        throw new HttpError(400, "validation_error", automatic
          ? "Files go with what the user logs, and this goal is measured from connected tools. Offer add_claim with a link instead."
          : "Files go with a goal's weeks, months or quarters, and this goal is logged once. Put a link in the entry's note instead.");
      }
      return { goal, grid, begun: grid.windows.filter((w) => w.start <= now().toISOString().slice(0, 10)) };
    };

    server.registerTool(
      "open_file_picker",
      {
        title: "Open file picker",
        description:
          "Open a form to attach a file (a document, sheet, screenshot or zip, up to 4 MB) as evidence to one period of a goal: a plan's, or the week, month or quarter of a goal that is logged regularly. The user picks the file there; you can't attach one yourself. If the app shows no form, tell them to open the goal on the website and attach it to the period. Larger files, up to 10 MB, go there too.",
        inputSchema: { goal_id: z.string().min(1).max(200), period: periodArg },
        annotations: READ_ONLY,
        _meta: cardMeta("file-picker"),
      },
      run("open_file_picker", async ({ goal_id, period }: { goal_id: string; period?: string | number }) => {
        const { goal, grid, begun } = await filePeriods(goal_id);
        const picked = grid.periodic ? grid.windows[pickWindow(grid, period)]! : null;
        if (picked && !begun.includes(picked)) throw new HttpError(400, "validation_error", `${picked.label} hasn't started yet.`);
        const form = attachForm(goal, begun.map((w) => ({ value: w.key, label: w.label })), picked?.key ?? null);
        return { heading: "Attach a file", forms: [form] };
      }),
    );

    server.registerTool(
      "attach_file",
      {
        title: "Attach file",
        description: "Keep the file the user picked in the open_file_picker form with the goal's period.",
        inputSchema: {
          goal_id: z.string().min(1).max(200),
          period_key: z.string().min(1).max(200).optional(),
          file: z.object({
            filename: z.string().trim().min(1).max(300),
            content_base64: z.string().min(1).max(Math.ceil(MAX_CARD_DOCUMENT_BYTES / 3) * 4),
          }),
        },
        annotations: ADDS,
        _meta: cardOnlyMeta(),
      },
      run("attach_file", async (args: { goal_id: string; period_key?: string; file: { filename: string; content_base64: string } }) => {
        const { goal, grid, begun } = await filePeriods(args.goal_id);
        const window = begun.find((w) => w.key === args.period_key) ?? null;
        if (grid.periodic && !window) throw new HttpError(400, "validation_error", "Pick the period the file belongs to.");
        uploads.spend(principal.userId.toHexString());
        const saved = await attachFile(principal, {
          goalId: args.goal_id,
          periodKey: window?.key ?? null,
          name: args.file.filename,
          bytes: Buffer.from(args.file.content_base64, "base64"),
        });
        return { saved: true, goal: goal.title, period: window?.label ?? null, file: saved.name };
      }),
    );
  }

  server.registerTool(
    "update_checklist",
    {
      title: "Update checklist",
      description:
        "For a milestone checklist tracker: tick, untick, add or remove items, or attach evidence to an item. Items match by id or label. A recurring checklist edits the current period's list.",
      inputSchema: {
        goal_id: z.string().min(1).max(200),
        part: partArg,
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
        part?: string | number;
        check?: string[];
        uncheck?: string[];
        add?: string[];
        remove?: string[];
        evidence?: Record<string, string>;
      }) => {
        const { goal, spec: whole } = await goalAndSpec(data, principal, args.goal_id);
        const target = logTarget(whole, args.goal_id, args.part);
        const spec = target.spec!;
        if (spec.widget !== "MILESTONE" && spec.widget !== "RECURRING_MILESTONE") {
          throw new HttpError(400, "validation_error", "This goal's tracker isn't a checklist. Check get_goal's howToLog.");
        }
        const at = now();
        const [entries, answers] = await Promise.all([
          data.goalInputs(principal, args.goal_id, ENTRY_LIMIT),
          data.goalContextAnswers(principal, args.goal_id),
        ]);
        const state = checklistState(spec, entriesOf(target, entries), target.part ? {} : answers, at.getTime());
        const stamp = at.getTime();
        const { items, changed } = applyChecklistEdit(state.items, args, (i) => `m-${stamp + i}`);
        const value = state.periodKey ? { periodKey: state.periodKey, items } : { items };
        const saved = await writes.appendReading(principal, { goalId: target.goalId, value, note: null, ts: at });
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
