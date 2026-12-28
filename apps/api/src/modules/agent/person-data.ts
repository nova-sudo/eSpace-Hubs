/**
 * What a run needs to know about the person, read through the same data layer
 * as the tools. routes.ts gives it the database, replay.test.ts a made-up person.
 */

import { readingSource, specVariant } from "../manager/goal-health.js";
import type { McpData } from "../mcp/data.js";
import type { McpManagerActions } from "../mcp/manager-actions.js";
import { savedReadings } from "../mcp/timeline.js";
import type { McpPrincipal } from "../mcp/tokens.js";
import { HttpError } from "../../middleware/error-handler.js";
import { targetStandings } from "../mcp/standing.js";
import { canReadTeam } from "../mcp/team-access.js";
import type { ChartAsk, LiveAsk } from "./app-tools.js";
import { arrangeFacts, checkArrangement, dayIn, type Arrangement } from "./arrange.js";
import { changeOf, undoOf } from "./changes.js";
import { chartWords, deliveryChart, goalChart, type DeliveryMeasure } from "./charts.js";
import type { RunInput } from "./input.js";
import { goalBoard, goalWeights, goalYear, teamGrid, type Filled, type GoalFacts } from "./live-blocks.js";
import { goalTitles, namesFor } from "./names.js";
import type { Chart, FilledPart, RunDeps } from "./run.js";

/** Every saved week a person can have on the page: years of them. */
const MAX_WEEKS = 200;
/** More saves than a year of weekly entries with their corrections. */
const CHART_ENTRIES = 2000;

async function chart(data: McpData, principal: McpPrincipal, ask: ChartAsk, now: Date): Promise<Chart | string> {
  const { measure } = ask;
  if (measure !== "progress" && measure !== "per_period") {
    const block = deliveryChart(measure as DeliveryMeasure, await data.listSnapshots(principal, MAX_WEEKS));
    return typeof block === "string" ? block : { title: block.title, blocks: [block], words: chartWords(block) };
  }
  const ids = [...new Set(ask.goal_ids)];
  const [titles, snapshots] = await Promise.all([goalTitles(data, principal), data.listSnapshots(principal, MAX_WEEKS)]);
  const unknown = ids.find((id) => !titles.has(id));
  if (unknown) return `The user has no goal with the id "${unknown}". Look it up with list_goals.`;
  const drawn = await Promise.all(ids.map(async (id) => {
    const spec = await data.goalSpec(principal, id);
    const saved = savedReadings(id, readingSource(spec, specVariant(spec)), snapshots);
    const [entries, files] = saved ? [[], []] : await Promise.all([data.goalInputs(principal, id, CHART_ENTRIES), data.goalFiles(principal, id)]);
    return { title: titles.get(id)!, block: goalChart({ spec, entries, files, saved, now: now.getTime(), measure }) };
  }));
  const shown = drawn.flatMap(({ title, block }) => (typeof block === "string" ? [] : [{ title, block }]));
  const missing = drawn.flatMap(({ title, block }) => (typeof block === "string" ? [ids.length > 1 ? `${title}: ${block}` : block] : []));
  if (shown.length === 0) return missing.join(" ");
  const one = shown.length === 1;
  return {
    title: one ? shown[0]!.title : `${shown.length} goals`,
    // Several goals: each chart is headed by its goal, on its own scale.
    blocks: shown.map(({ title, block }) => (one ? block : { ...block, title: `${title}: ${block.title.charAt(0).toLowerCase()}${block.title.slice(1)}` })),
    words: [...shown.map(({ title, block }) => (one ? chartWords(block) : `${title}. ${chartWords(block)}`)), ...missing.map((m) => `No chart for ${m}`)].join("\n"),
  };
}

async function goalFacts(data: McpData, principal: McpPrincipal, now: Date): Promise<GoalFacts> {
  const [tree, health, snapshots] = await Promise.all([data.goalTree(principal), data.goalHealth(principal), data.listSnapshots(principal, MAX_WEEKS)]);
  return { tree, health, snapshots, now, standings: await targetStandings(data, principal, tree, snapshots, now) };
}

/** The entries of goals logged by hand that have no periods to say when. */
async function looseEntries(data: McpData, principal: McpPrincipal, { health }: GoalFacts, only: string[] | undefined) {
  const rows = health.groups.flatMap((g) => g.goals).filter((r) => !r.periods && !r.source && r.entryCount > 0 && (!only || only.includes(r.id)));
  return new Map(await Promise.all(rows.map(async (r) => [r.id, await data.goalInputs(principal, r.id, CHART_ENTRIES)] as const)));
}

async function team(data: McpData, principal: McpPrincipal) {
  if (!data.team || !canReadTeam(principal)) return "Only managers can see team data.";
  const reports = await data.team.reports(principal);
  const [health, approvals] = await Promise.all([Promise.all(reports.map((r) => data.team!.health(principal, r))), data.team.pendingApprovals(principal)]);
  return teamGrid(health, approvals);
}

/** The parts of one view. What the goal parts share is read once. */
function fill(data: McpData, principal: McpPrincipal, asks: LiveAsk[], now: Date): Promise<Array<FilledPart | string>> {
  let facts: Promise<GoalFacts> | null = null;
  const read = () => (facts ??= goalFacts(data, principal, now));
  const one = (f: Filled | string): FilledPart | string => (typeof f === "string" ? f : { blocks: [f.block], words: f.words });
  return Promise.all(asks.map(async (ask) => {
    try {
      switch (ask.type) {
        case "goal_board": return one(goalBoard(await read(), ask.goal_ids));
        case "goal_year": {
          const f = await read();
          return one(goalYear(f, await looseEntries(data, principal, f, ask.goal_ids), ask.goal_ids));
        }
        case "goal_weights": return one(goalWeights(await read()));
        case "team_grid": return one(await team(data, principal));
        case "chart": return await chart(data, principal, ask, now);
      }
    } catch (err) {
      return err instanceof HttpError ? err.message : "This part couldn't be read just now.";
    }
  }));
}

export function personData(
  data: McpData,
  manager: McpManagerActions,
  principal: McpPrincipal,
  { timeZone, goalId: openGoal }: RunInput["forwardedProps"],
  now: () => Date = () => new Date(),
): Pick<RunDeps, "names" | "chart" | "fill" | "changeOf" | "undoOf" | "checkArrangement"> {
  return {
    names: (call) => namesFor(data, manager, principal, call),
    chart: (ask) => chart(data, principal, ask, now()),
    fill: (asks) => fill(data, principal, asks, now()),
    changeOf: (name, args) => changeOf(data, principal, name, args, now(), manager),
    undoOf: (goalId, entryId) => undoOf(data, principal, goalId, entryId),
    checkArrangement: async (a: Arrangement) => {
      const [tree, guided, snapshots] = await Promise.all([
        data.goalTree(principal),
        data.guided?.(principal) ?? {},
        data.listSnapshots(principal, MAX_WEEKS),
      ]);
      return checkArrangement(a, arrangeFacts(tree, guided, snapshots), dayIn(now(), timeZone), openGoal);
    },
  };
}
