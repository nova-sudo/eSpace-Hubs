/**
 * Fixing a goal's setup without rebuilding its tracker: change what it reads
 * and aims for (tracker-settings.ts), hand the goal to someone else to judge
 * or take it back, and find where a pasted link belongs (links.ts).
 */

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { HttpError } from "../../middleware/error-handler.js";
import type { McpData } from "./data.js";
import { placesFor, readLink } from "./links.js";
import { loggingGuide } from "./logging.js";
import type { McpPrincipal } from "./tokens.js";
import { ownGoal } from "./tracker-tools.js";
import { changeSettings, settingsOf, type SettingsChange } from "./tracker-settings.js";
import type { McpWrites } from "./writes.js";

type Run = <A>(tool: string, body: (args: A) => Promise<unknown>) => (args: A) => Promise<CallToolResult>;

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const;
const CHANGES = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false } as const;

const MAX_PLACES = 20;
const goalId = z.string().min(1).max(200);
const text = z.string().trim().min(1).max(300);

const environment = z
  .object({
    provider: z.enum(["github", "github_actions", "gitlab", "jenkins"]).describe('"github": a GitHub environment (Vercel records its deploys there). "github_actions": a deploy workflow.'),
    repo: text.optional().describe('"owner/name". Not for Jenkins.'),
    environment: text.optional().describe("For github or gitlab: the environment's name."),
    branch: text.optional().describe("For github_actions (needed) or gitlab: the branch it deploys."),
    workflow: text.optional().describe("For github_actions: the workflow file, e.g. deploy.yml."),
    job: text.optional().describe("For jenkins: the job."),
    runbook: z.string().trim().max(2_000).optional().describe("Address of its runbook file on GitHub or GitLab."),
  })
  .strict();

export interface HandOver {
  goal_id: string;
  to: "manager" | "senior" | "peer" | "me";
  why?: string;
}

/** The spec with someone else judging the goal, or the user again. */
export function handOver(spec: Record<string, unknown> | null, { to, why }: Omit<HandOver, "goal_id">): Record<string, unknown> {
  if (!spec) throw new HttpError(400, "no_tracker", "This goal has no tracker yet. Set one up first.");
  const now = spec.delegated as { delegated?: boolean; judge?: string; note?: string } | null | undefined;
  if (to === "me") {
    if (!now?.delegated) throw new HttpError(400, "validation_error", "Nobody else judges this goal, so there is nothing to take back.");
    return { ...spec, delegated: { ...now, delegated: false } };
  }
  if (now?.delegated && now.judge === to && (why === undefined || why === now.note)) {
    throw new HttpError(400, "validation_error", "They judge this goal already.");
  }
  return { ...spec, delegated: { ...now, delegated: true, judge: to, ...(why?.trim() ? { note: why.trim() } : {}) } };
}

export function registerLinkTool(server: McpServer, principal: McpPrincipal, data: McpData, run: Run): void {
  server.registerTool(
    "place_link",
    {
      title: "Find where a link belongs",
      description:
        "The user pasted a link (a runbook, a pull request, a repo, a deploy workflow, a rota, a document) and it isn't clear where it goes: lists the places it fits, the ones missing something first, each with the tool and arguments that save it. It reads the address only, not the page, and saves nothing. If one place is missing it, use that one; if several fit, ask which.",
      inputSchema: { url: z.string().min(1).max(2_000), goal_id: goalId.optional().describe("Only look at this goal, when the user means one.") },
      annotations: READ_ONLY,
    },
    run("place_link", async ({ url, goal_id }: { url: string; goal_id?: string }) => {
      const link = readLink(url);
      const tree = await data.goalTree(principal);
      const goals = [...tree.l1s, ...tree.assigned].flatMap((l1) => l1.l2s ?? []).filter((g) => !goal_id || g.id === goal_id);
      if (goal_id && goals.length === 0) throw new HttpError(404, "not_found", "No goal with that id. Use list_goals to find it.");
      const specs = await Promise.all(goals.map(async (g) => ({ id: g.id, title: g.title, spec: await data.goalSpec(principal, g.id) })));
      const places = placesFor(link, specs);
      return { link, places: places.slice(0, MAX_PLACES), more: Math.max(0, places.length - MAX_PLACES) };
    }),
  );
}

export function registerSetupTools(server: McpServer, principal: McpPrincipal, data: McpData, writes: McpWrites, run: Run): void {
  const updateTracker = writes.updateTracker?.bind(writes);
  if (!updateTracker) return;

  server.registerTool(
    "update_tracker_settings",
    {
      title: "Change a tracker's settings",
      description:
        "Change what a goal's tracker reads or aims for, and keep the tracker, its history and its levels: the target number, the repo, the PR labels, the Jira ticket type, the Jenkins job, the dev environments and their runbook links, or a scorecard's weights. get_goal's settings shows them now, and howToLog.needs what is missing. Pass only what the user asked to change. For a different kind of tracker, or a plan, use preview_tracker and save_tracker.",
      inputSchema: {
        goal_id: goalId,
        part: z.union([z.number().int().min(1).max(10), text]).optional().describe("Only for a scorecard: which part to change, by number or name."),
        target: z.number().optional().describe("The new number to reach, or to stay under when it is a limit."),
        repo: z.string().trim().max(300).nullable().optional().describe('Count only this repo, "owner/name". null counts every repo.'),
        labels: z.array(z.string().trim().min(1).max(100)).max(10).optional().describe("The PR labels that count. Replaces the ones set."),
        count_labels_as: z.enum(["share", "count"]).optional(),
        ticket_type: text.optional(),
        job: text.optional().describe("The Jenkins job to read."),
        add_environments: z.array(environment).max(8).optional(),
        remove_environments: z.array(text).max(8).optional().describe("Names, as settings shows them."),
        runbooks: z.record(text, z.string().trim().max(2_000).nullable()).optional().describe("Environment name to its runbook link: the address of a file on GitHub or GitLab. null removes it."),
        weights: z.record(text, z.number().min(0).max(100)).optional().describe("Scorecard part (number or name) to its weight. All parts add up to 100."),
      },
      annotations: CHANGES,
    },
    run("update_tracker_settings", async ({ goal_id, ...change }: { goal_id: string } & SettingsChange) => {
      const goal = await ownGoal(data, principal, goal_id);
      const { spec, changed } = changeSettings(goal_id, await data.goalSpec(principal, goal_id), change);
      await updateTracker(principal, goal_id, spec);
      return {
        saved: true, goal: goal.title, changed, settings: settingsOf(spec), stillNeeds: loggingGuide(spec).needs,
        ...(change.target !== undefined && spec.tierScale ? { note: "The goal's levels keep their own numbers. Changing the target doesn't move them." } : {}),
      };
    }),
  );

  server.registerTool(
    "hand_over_goal",
    {
      title: "Hand a goal over",
      description:
        "Say that someone else judges one of the user's goals (their manager, a senior or a peer), so they don't log it, or take it back with to: \"me\". The tracker and its entries stay. A goal judged by the manager joins their grading queue.",
      inputSchema: {
        goal_id: goalId,
        to: z.enum(["manager", "senior", "peer", "me"]),
        why: z.string().trim().max(500).optional().describe("Only words the user gave."),
      },
      annotations: CHANGES,
    },
    run("hand_over_goal", async ({ goal_id, ...change }: HandOver) => {
      const goal = await ownGoal(data, principal, goal_id);
      await updateTracker(principal, goal_id, handOver(await data.goalSpec(principal, goal_id), change));
      return { saved: true, goal: goal.title, judgedBy: change.to === "me" ? "the user" : change.to };
    }),
  );
}
