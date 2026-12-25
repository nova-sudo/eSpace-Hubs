/**
 * The agent's own tools: they read and change nothing, they only decide what
 * the person sees. Everything about goals comes from the MCP tools (tools.ts).
 *
 * `show_view` is described by meaning (metrics, a table, bars), never by
 * markup or styling: the website draws it with the design system.
 */

import { z } from "zod";
import { HUBS } from "@espace-devhub/shared/hubs";
import { arrangeSchema } from "./arrange.js";
import type { ActivityType } from "./events.js";

const text = (max: number) => z.string().trim().min(1).max(max);
const tone = z
  .enum(["good", "info", "waiting", "behind"])
  .optional()
  .describe("What the value means: good = on pace, waiting = needs someone, behind = late or missed. Omit when neutral.");

const block = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("metrics"),
    items: z.array(z.object({ label: text(80), value: text(40), note: text(120).optional(), tone })).min(1).max(6),
  }),
  z.object({
    type: z.literal("bars"),
    title: text(120).optional(),
    unit: z.string().max(20).optional(),
    items: z.array(z.object({ label: text(80), value: z.number().min(0), tone })).min(1).max(12),
  }),
  z.object({
    type: z.literal("chart"),
    title: text(120).optional().describe("What the numbers count, for example Merged pull requests."),
    points: z.array(z.object({ label: text(20), value: z.number().min(0) })).min(2).max(60).describe("Oldest first."),
  }),
  z.object({
    type: z.literal("table"),
    title: text(120).optional(),
    columns: z.array(text(60)).min(1).max(6),
    rows: z.array(z.array(z.string().max(300)).max(6)).min(1).max(40),
  }),
  z.object({
    type: z.literal("facts"),
    title: text(120).optional(),
    items: z.array(z.object({ label: text(80), value: text(400) })).min(1).max(12),
  }),
  z.object({
    type: z.literal("list"),
    title: text(120).optional(),
    items: z
      .array(
        z.object({
          title: text(200),
          detail: text(400).optional(),
          tone,
          ask: text(300).optional().describe("Makes the row clickable: what the user would say to continue with it."),
        }),
      )
      .min(1)
      .max(12),
  }),
]);

const viewSchema = z.object({ title: text(120), blocks: z.array(block).min(1).max(6) });

const choicesSchema = z.object({
  question: text(200).optional(),
  options: z
    .array(z.object({ label: text(60), message: text(400).optional().describe("What picking it says, when the label is too short to be clear.") }))
    .min(2)
    .max(5),
});

/** Pages worth offering, by hub page slot. The website maps a slot to its path. */
const PAGES: Record<string, string> = {
  dashboard: "the overview: every goal's health, or the team list for a manager",
  goals: "the goal map",
  plan: "the Goal Completion Plan",
  evidence: "starred evidence and its export",
  reviews: "the pull request reviews log",
  snapshots: "weekly snapshots",
  approvals: "trackers waiting for approval",
  delegated: "goals waiting for a grade",
  tierpolicies: "shared goals and tier policies",
  sharedgoals: "goals shared with the user",
  notifications: "the inbox",
  settings: "connected tools, notifications, account and AI assistants",
};

export function pagesFor(hub: string | undefined): string[] {
  const pages = (HUBS as Record<string, { pages: Record<string, string> } | undefined>)[hub ?? ""]?.pages ?? {};
  return Object.keys(PAGES).filter((slot) => slot in pages);
}

export interface AppTool {
  name: string;
  title: string;
  description: string;
  schema: z.ZodType;
  activity: ActivityType;
  /** The turn is over once this is shown: the next move is the person's. */
  endsTurn?: boolean;
  /** Checked against the person's own data before it is shown (run.ts). */
  check?: "arrange";
  /** Its content is worked out from the person's own data, not written by the model (run.ts). */
  source?: "goalChart";
}

export function appTools(hub: string | undefined): AppTool[] {
  const pages = pagesFor(hub);
  const tools: AppTool[] = [
    {
      name: "show_view",
      title: "Putting it together",
      description:
        "Show the user a small view you compose, when no card fits: a comparison, a filtered table, a chart. " +
        "Use chart for how something changed over weeks or months, and bars to compare named things. " +
        "Every value must come from a tool result or from the user. Prefer a tool's own card when one shows the same thing.",
      schema: viewSchema,
      activity: "view",
    },
    {
      name: "chart_goal",
      title: "Drawing the chart",
      description:
        "Show a chart of what the user logged for one goal, a column per week, month or quarter. The app counts it from their own entries " +
        "and tells you the numbers. Use it when they ask for a chart, graph or trend of their submissions, entries or progress. " +
        "For a goal measured automatically use weekly_trend in arrange_page, where there is one.",
      schema: z.object({ goal_id: z.string().min(1).max(200) }),
      activity: "view",
      source: "goalChart",
    },
    {
      name: "offer_choices",
      title: "Preparing the choices",
      description:
        "Show 2 to 5 buttons with likely replies, so the user can click and not type. Use it whenever you ask a question with a short list " +
        "of answers. Write the question in `question`, not in your text. This ends your turn.",
      schema: choicesSchema,
      activity: "choices",
      endsTurn: true,
    },
  ];
  if (hub === "dev") {
    tools.push({
      name: "arrange_page",
      title: "Rearranging the page",
      description:
        "Rearrange the page around the user's own goals: bring up to 2 goals forward and up to 3 pieces beside them. " +
        "actions names the plan actions the answer is about (up to 8): the Plan page keeps them in view and folds the rest. " +
        "plan_action shows one action of their completion plan (ids from open_process, process plan); add move_to to suggest another date, " +
        "which the user keeps or undoes. weekly_trend shows a goal's saved weeks; mark_week points at one. " +
        "Each call describes everything that should be on the page: what you leave out goes away. " +
        "Set keep_cards when a card from an earlier answer should stay.",
      schema: arrangeSchema,
      activity: "arrange",
      check: "arrange",
    });
  }
  if (pages.length > 0) {
    tools.push({
      name: "open_page",
      title: "Finding the page",
      description:
        "Bring a full page of the website: for work that needs its whole screen, or that no card covers. Pages: " +
        `${pages.map((p) => `${p} (${PAGES[p]})`).join("; ")}.`,
      schema: z.object({
        page: z.enum(pages as [string, ...string[]]),
        reason: text(160).describe("What the user can do there, in a few words."),
        go: z.boolean().describe("true only when the user asked to go to this page; false shows a link."),
        ...(hub === "dev"
          ? { do: z.literal("send_review").optional().describe("With page evidence: opens it ready to send the review to their manager. They press Submit there.") }
          : {}),
      }),
      activity: "page",
    });
  }
  return tools;
}
