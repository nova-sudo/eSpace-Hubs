/**
 * Tools that open an in-chat form, so a developer taps instead of typing:
 * open_check_in (log everything that is owed), open_goal_form,
 * open_tracker_setup and open_evidence_picker, plus star_evidence, the
 * picker's save. The open_* tools only read; the forms they return
 * (forms.ts) save through the existing write tools.
 *
 * Registered for read-and-write tokens only: a form that can't be saved
 * is worse than none.
 */

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { GOAL_STATUS, isAssignedGoalId, SEVERITY } from "@espace-devhub/shared/goal-specs";
import type { GoalL2 } from "../../db/types.js";
import { HttpError } from "../../middleware/error-handler.js";
import type { McpData } from "./data.js";
import type { FormModel } from "./form-model.js";
import { contextForm, goalForm, logForms, needsContext, owedPeriods, trackerSetupForm } from "./forms.js";
import { cardMeta } from "./cards.js";
import { canUsePlanDocument } from "./plan-goal.js";
import { loggingGuide } from "./logging.js";
import { NO_WORK, type RecentWork } from "./recent-work.js";
import type { McpPrincipal } from "./tokens.js";
import { trackerPreview } from "./trackers.js";
import { findGoal } from "./tree-edit.js";
import { needsUser } from "./views.js";
import type { McpWrites } from "./writes.js";

type Run = <A>(tool: string, body: (args: A) => Promise<unknown>) => (args: A) => Promise<CallToolResult>;

const OPENS = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const;
const OPENS_LIVE = { readOnlyHint: true, destructiveHint: false, openWorldHint: true } as const;
const STARS = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

const ENTRY_LIMIT = 500;
/** Missed plan periods offered per goal in one check-in, oldest first. */
const MAX_OWED_PER_GOAL = 4;
const DAY_MS = 24 * 60 * 60 * 1000;
const LABEL_WINDOW_DAYS = 90;

const TELL =
  "If the app shows the form, stop there and let the user fill it in; don't ask for the same values in text. If it doesn't, walk the user through the fields and call the tool each action names.";

export function registerFormTools(
  server: McpServer,
  principal: McpPrincipal,
  data: McpData,
  writes: McpWrites,
  run: Run,
  now: () => Date,
): void {
  const work = async (days: number): Promise<RecentWork> =>
    data.recentWork ? data.recentWork(principal, new Date(now().getTime() - days * DAY_MS)) : NO_WORK;

  /** Everything one goal still needs from the user, as forms. */
  async function formsFor(
    goal: { id: string; title: string },
    opts: { period?: string | number; day?: string; owed: boolean },
  ): Promise<FormModel[]> {
    const [spec, entries, answers] = await Promise.all([
      data.goalSpec(principal, goal.id),
      data.goalInputs(principal, goal.id, ENTRY_LIMIT),
      data.goalContextAnswers(principal, goal.id),
    ]);
    const at = now().getTime();
    const forms: FormModel[] = [];
    if (needsContext(spec, answers)) {
      const picks = loggingGuide(spec).contextQuestions.some((q) => q.kind === "repo_select" || q.kind === "label_select");
      const form = contextForm(goal, spec, answers, picks ? await work(LABEL_WINDOW_DAYS) : NO_WORK);
      if (form) forms.push(form);
    }
    const log = (period?: string | number) => logForms({ goal, spec, entries, answers, now: at, period, day: opts.day });
    const owed = opts.owed && opts.period === undefined ? owedPeriods(spec, entries, at).slice(0, MAX_OWED_PER_GOAL) : [];
    if (owed.length > 0) forms.push(...owed.flatMap((n) => log(n)));
    else forms.push(...log(opts.period));
    return forms;
  }

  server.registerTool(
    "open_check_in",
    {
      title: "Open check-in",
      description: `Open a form to log progress by tapping: every goal that is behind or not logged (missed plan periods included), or one goal with goal_id. It works out each goal's tracker, so there is no need to call get_goal or get_period first. Prefer this over asking for values in chat. ${TELL}`,
      inputSchema: {
        goal_id: z.string().min(1).max(200).optional().describe("One goal. Omit for everything that needs logging."),
        period: z
          .union([z.string().trim().min(1).max(64), z.number().int().min(1).max(400)])
          .optional()
          .describe("With goal_id, for a plan: the period number, key or label. Defaults to the current one."),
        date: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.")
          .optional()
          .describe("With goal_id, for a reading: the day it is for. Defaults to today."),
        include_on_pace: z.boolean().default(false).describe("Also include goals that are up to date."),
        limit: z.number().int().min(1).max(20).default(8).describe("Most goals to include."),
      },
      annotations: OPENS,
      _meta: cardMeta("check-in"),
    },
    run(
      "open_check_in",
      async (args: { goal_id?: string; period?: string | number; date?: string; include_on_pace: boolean; limit: number }) => {
        if (args.goal_id) {
          if (args.date && args.date > now().toISOString().slice(0, 10)) {
            throw new HttpError(400, "validation_error", "A reading can't be for a future date.");
          }
          const tree = await data.goalTree(principal);
          const goal = findGoal([...tree.l1s, ...tree.assigned], args.goal_id);
          if (!goal) throw new HttpError(404, "not_found", "No goal with that id. Use list_goals to find it.");
          return { heading: goal.title, forms: await formsFor(goal, { period: args.period, day: args.date, owed: false }), cantLog: [], noTracker: [], more: 0 };
        }
        const rank = (s: string) => {
          const i = SEVERITY.indexOf(s as (typeof SEVERITY)[number]);
          return i < 0 ? SEVERITY.length : i;
        };
        const health = await data.goalHealth(principal);
        const rows = health.groups
          .flatMap((g) => g.goals)
          .filter((r) => needsUser(r) || (args.include_on_pace && r.status === GOAL_STATUS.ON_PACE))
          .sort((a, b) => rank(a.status) - rank(b.status));
        const noTracker = rows.filter((r) => r.status === GOAL_STATUS.UNCLASSIFIED).map((r) => ({ goalId: r.id, goal: r.title }));
        const loggable = rows.filter((r) => r.status !== GOAL_STATUS.UNCLASSIFIED);
        const shown = loggable.slice(0, args.limit);
        const built = await Promise.all(
          shown.map(async (r) => {
            try {
              return await formsFor(r, { owed: true });
            } catch (err) {
              // One goal's odd tracker (a plan outside its cycle, say) never hides the rest.
              if (!(err instanceof HttpError)) throw err;
              return [{ kind: "notice" as const, goalId: r.id, title: r.title, subtitle: null, message: err.message, fields: [], actions: [] }];
            }
          }),
        );
        const all = built.flat();
        const forms = all.filter((f) => f.kind !== "notice");
        return {
          heading: forms.length > 0 ? "Check-in" : "Nothing to log right now",
          forms,
          cantLog: all.filter((f) => f.kind === "notice").map((f) => ({ goalId: f.goalId, goal: f.title, why: f.message })),
          noTracker,
          more: loggable.length - shown.length,
        };
      },
    ),
  );

  server.registerTool(
    "open_goal_form",
    {
      title: "Open goal form",
      description: `Open a form to add a goal or an objective, or to edit one with goal_id. Pass anything the user already said in prefill. ${TELL}`,
      inputSchema: {
        goal_id: z.string().min(1).max(200).optional().describe("The goal or objective to edit. Omit to add one."),
        parent_id: z.string().min(1).max(200).optional().describe("The objective a new goal goes under."),
        level: z.enum(["goal", "objective"]).optional().describe("What to add. Defaults to a goal."),
        prefill: z
          .object({
            title: z.string().max(1_000),
            description: z.string().max(8_000),
            rubric: z.string().max(8_000),
            category: z.string().max(200),
            code: z.string().max(200),
            weightage: z.number().min(0).max(100),
            priority: z.enum(["", "low", "medium", "high"]),
            start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
            due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          })
          .partial()
          .optional()
          .describe("Values to start the form with. The user still presses save."),
      },
      annotations: OPENS,
      _meta: cardMeta("goal-form"),
    },
    run(
      "open_goal_form",
      async (args: { goal_id?: string; parent_id?: string; level?: "goal" | "objective"; prefill?: Record<string, unknown> }) => {
        if (isAssignedGoalId(args.goal_id ?? "") || isAssignedGoalId(args.parent_id ?? "")) {
          throw new HttpError(403, "assigned_goal_readonly", "Shared goals are set by your manager and can't be edited here.");
        }
        const tree = await data.goalTree(principal);
        const form = goalForm(tree.l1s, { goalId: args.goal_id, parentId: args.parent_id, level: args.level });
        for (const f of form.fields) {
          const v = args.prefill?.[f.path[0]!];
          if (v === undefined) continue;
          f.value = v;
          // Not typed by the user, so it has to be sent even if left as is.
          f.always = true;
        }
        return { heading: form.title, forms: [form] };
      },
    ),
  );

  server.registerTool(
    "open_tracker_setup",
    {
      title: "Open tracker setup",
      description: `Open a form to set up trackers by tapping: pick "Suggest a tracker" or describe your own, see the preview, save. A personal development plan goal asks for the plan document instead. One goal with goal_id, or every goal that has none. ${TELL}`,
      inputSchema: {
        goal_id: z.string().min(1).max(200).optional(),
        limit: z.number().int().min(1).max(20).default(8),
      },
      annotations: OPENS,
      _meta: cardMeta("tracker-setup"),
    },
    run("open_tracker_setup", async (args: { goal_id?: string; limit: number }) => {
      if (args.goal_id && isAssignedGoalId(args.goal_id)) {
        throw new HttpError(403, "assigned_goal_readonly", "This goal was shared with you; its tracker is set by the person who shared it.");
      }
      const tree = await data.goalTree(principal);
      let goals: GoalL2[];
      if (args.goal_id) {
        const goal = findGoal(tree.l1s, args.goal_id);
        if (!goal) throw new HttpError(404, "not_found", "No goal with that id. Use list_goals to find it.");
        goals = [goal];
      } else {
        goals = tree.l1s.flatMap((l1) => l1.l2s);
      }
      const specs = await Promise.all(goals.map((g) => data.goalSpec(principal, g.id)));
      const open = goals.map((goal, i) => ({ goal, spec: specs[i]! })).filter((x) => args.goal_id || !x.spec);
      return {
        heading: open.length > 0 ? "Set up trackers" : "Every goal has a tracker",
        forms: open.slice(0, args.limit).map(({ goal, spec }) => {
          const p = spec ? trackerPreview(spec) : null;
          return trackerSetupForm(goal, p ? (p.kind ?? p.widget) : null, canUsePlanDocument(principal.user));
        }),
        more: Math.max(0, open.length - args.limit),
      };
    }),
  );

  server.registerTool(
    "open_evidence_picker",
    {
      title: "Open evidence picker",
      description: `Open a list of the user's recently merged pull requests (from their connected GitHub and GitLab) to star as evidence by tapping, each with an optional impact note. Use it instead of asking the user to paste their work. Tickets and reviews aren't listed: use log_evidence for those. If the app shows the list, let the user pick; if not, show it in text and save their picks with star_evidence.`,
      inputSchema: {
        days: z.number().int().min(1).max(365).default(30).describe("How far back to look."),
      },
      annotations: OPENS_LIVE,
      _meta: cardMeta("evidence-picker"),
    },
    run("open_evidence_picker", async ({ days }: { days: number }) => {
      const [recent, starred] = await Promise.all([work(days), data.listEvidence(principal, 200)]);
      const have = new Map(starred.map((e) => [e.id, e.impact]));
      const problem =
        recent.connected.length === 0
          ? "GitHub and GitLab aren't connected. Connect one on the website under Settings, then try again."
          : recent.unavailable.length > 0
            ? `Couldn't read ${recent.unavailable.join(" and ")} just now, so this list may be missing work.`
            : null;
      return {
        heading: "Pick your evidence",
        days,
        items: recent.items.map((i) => ({ ...i, starred: have.has(i.id), impact: have.get(i.id) ?? "" })),
        problem,
        save: { tool: "star_evidence", takes: "items: [{ id, ref, title, date, impact? }]" },
      };
    }),
  );

  server.registerTool(
    "star_evidence",
    {
      title: "Star evidence",
      description:
        "Star several merged pull requests from open_evidence_picker as evidence in one go. Pass each item's id, ref, title and merge date as listed, with an optional impact note. Starring one again updates its note.",
      inputSchema: {
        items: z
          .array(
            z.object({
              id: z.string().regex(/^mr-(gh-)?\d+$/, "Use the id from open_evidence_picker."),
              ref: z.string().trim().min(1).max(256),
              title: z.string().trim().min(1).max(1_000),
              date: z.string().max(64).optional(),
              impact: z.string().max(4_000).optional(),
            }),
          )
          .min(1)
          .max(50),
      },
      annotations: STARS,
    },
    run(
      "star_evidence",
      async ({ items }: { items: Array<{ id: string; ref: string; title: string; date?: string; impact?: string }> }) => {
        const today = now().toISOString().slice(0, 10);
        let added = 0;
        for (const i of items) {
          const out = await writes.upsertEvidence(principal, {
            id: i.id,
            kind: "merged-pr",
            ref: i.ref,
            title: i.title,
            date: i.date?.slice(0, 10) || today,
            impact: i.impact?.trim() ?? "",
          });
          if (out.created) added += 1;
        }
        return { saved: true, added, updated: items.length - added, starred: items.map((i) => ({ id: i.id, ref: i.ref, title: i.title })) };
      },
    ),
  );

  const unstar = writes.unstarEvidence?.bind(writes);
  if (unstar) {
    server.registerTool(
      "unstar_evidence",
      {
        title: "Remove starred evidence",
        description:
          "Take one item off the user's starred evidence, with its impact note and the goals it was linked to (id from list_evidence). The pull request, ticket or review itself is not touched, and it can be starred again.",
        inputSchema: { evidence_id: z.string().min(1).max(256) },
        annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
      },
      run("unstar_evidence", async ({ evidence_id }: { evidence_id: string }) => {
        const { ref, title } = await unstar(principal, evidence_id);
        return { removed: true, ref, title };
      }),
    );
  }
}
