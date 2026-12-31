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
import { canReadTeam, resolveTeamReport } from "../mcp/team-access.js";
import type { ChartAsk, LiveAsk, LookAsk } from "./app-tools.js";
import { arrangeFacts, checkArrangement, dayIn, type Arrangement } from "./arrange.js";
import { changeOf, undoOf } from "./changes.js";
import { chartWords, deliveryChart, goalChart, type ChartBlock, type DeliveryMeasure } from "./charts.js";
import { explore, exploreProblem, exploreSchema, readFrom, spanOf, workWords, type ExploreAsk, type ExploreData, type ExploreGoal } from "./explore.js";
import type { RunInput } from "./input.js";
import { deliveredWork } from "./delivered-work.js";
import { goalBoard, goalWeights, goalYear, teamGrid, type Filled, type GoalFacts } from "./live-blocks.js";
import { goalTitles, namesFor } from "./names.js";
import { goalOpening, teamOpening, type OpeningView } from "./opening.js";
import { mongoMemory, type MemoryStore } from "./profile.js";
import type { Chart, FilledPart, RunDeps } from "./run.js";
import { whatIf } from "./what-if.js";
import { loadWorkOnce, WORK_KINDS, type WorkData, type WorkKind } from "./work-data.js";

/** Every saved week a person can have on the page: years of them. */
const MAX_WEEKS = 200;
/** More saves than a year of weekly entries with their corrections. */
const CHART_ENTRIES = 2000;

async function chart(data: McpData, principal: McpPrincipal, ask: ChartAsk, now: Date): Promise<Chart | string> {
  const { measure, form } = ask;
  const formed = (block: ChartBlock): ChartBlock => (form ? { ...block, form } : block);
  if (measure !== "progress" && measure !== "per_period") {
    const block = deliveryChart(measure as DeliveryMeasure, await data.listSnapshots(principal, MAX_WEEKS));
    return typeof block === "string" ? block : { title: block.title, blocks: [formed(block)], words: chartWords(formed(block)) };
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
  const shown = drawn.flatMap(({ title, block }) => (typeof block === "string" ? [] : [{ title, block: formed(block) }]));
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

/** What a report handed in, for one goal or for every goal with something in it. */
async function delivered(data: McpData, principal: McpPrincipal, ask: { user_id: string; goal_id?: string }) {
  if (!data.team || !canReadTeam(principal)) return "Only managers can see team data.";
  const team = data.team;
  const report = await resolveTeamReport(principal, ask.user_id, { findUser: team.findUser });
  const ids = ask.goal_id ? [ask.goal_id] : (await team.health(principal, report)).groups.flatMap((g) => g.goals.map((x) => x.id));
  const goals = await Promise.all(ids.map((id) => team.deliverables(principal, report, id)));
  return deliveredWork(report, goals);
}

/** Reads the person's real work; replay.test.ts gives a made-up one. */
export type WorkReader = (kind: WorkKind, since: number, repos: string[]) => Promise<WorkData>;

const workReader = ({ orgId, userId, user }: McpPrincipal): WorkReader => (kind, since, repos) =>
  loadWorkOnce({ orgId, userId, engagement: user.engagement }, kind, since, repos);

/** Repositories named in full, when every one of these asks names one. */
const reposOf = (wheres: Array<{ repo?: string } | undefined>) => {
  const named = wheres.map((w) => w?.repo?.toLowerCase());
  return named.every((r) => r?.includes("/")) ? [...new Set(named as string[])] : [];
};

async function explored(data: McpData, principal: McpPrincipal, work: WorkReader, ask: ExploreAsk, now: Date): Promise<FilledPart | string> {
  const problem = exploreProblem(ask);
  if (problem) return problem;
  const since = readFrom(ask, now.getTime());
  const kinds = WORK_KINDS.filter((k) => ask.series.some((s) => s.of === k));
  const ids = [...new Set(ask.series.flatMap((s) => (s.of === "goal" ? [s.goal_id!] : [])))];
  const [titles, snapshots, rows] = await Promise.all([
    ids.length ? goalTitles(data, principal) : new Map<string, string>(),
    ask.series.some((s) => !(WORK_KINDS as readonly string[]).includes(s.of)) ? data.listSnapshots(principal, MAX_WEEKS) : [],
    Promise.all(kinds.map(async (k) => [k, await work(k, since, k === "builds" ? reposOf(ask.series.filter((s) => s.of === k).map((s) => s.where)) : [])] as const)),
  ]);
  const goals = new Map(await Promise.all(ids.filter((id) => titles.has(id)).map(async (id): Promise<[string, ExploreGoal]> => {
    const spec = await data.goalSpec(principal, id);
    const saved = savedReadings(id, readingSource(spec, specVariant(spec)), snapshots);
    return [id, { title: titles.get(id)!, spec, saved, entries: saved ? [] : await data.goalInputs(principal, id, CHART_ENTRIES) }];
  })));
  const drawn = explore(ask, { goals, snapshots, work: Object.fromEntries(rows) as ExploreData["work"] }, now.getTime());
  return typeof drawn === "string" ? drawn : { blocks: [drawn.block], words: drawn.words };
}

async function projected(data: McpData, principal: McpPrincipal, { goal_id: id, per }: { goal_id: string; per?: number }, now: Date): Promise<FilledPart | string> {
  const [tree, snapshots, spec] = await Promise.all([data.goalTree(principal), data.listSnapshots(principal, MAX_WEEKS), data.goalSpec(principal, id)]);
  const goal = [...tree.l1s, ...tree.assigned].flatMap((l1) => l1.l2s ?? []).find((g) => g.id === id);
  if (!goal) return `The user has no goal with the id "${id}". Look it up with list_goals.`;
  const saved = savedReadings(id, readingSource(spec, specVariant(spec)), snapshots);
  const entries = saved ? [] : await data.goalInputs(principal, id, CHART_ENTRIES);
  const one = whatIf({ goalId: id, title: goal.title, spec, entries, saved, dueDate: goal.dueDate || null, now: now.getTime(), per });
  return typeof one === "string" ? one : { blocks: [one.block], words: one.words };
}

async function look(work: WorkReader, ask: LookAsk, now: Date): Promise<string> {
  const span = spanOf({ ...ask, range: ask.range ?? "last_90_days" }, now.getTime());
  const rows = await work(ask.of, span.from, ask.of === "builds" ? reposOf([ask.where]) : []);
  return workWords(ask.of, rows, ask.where, span);
}

/** What Home opens with, or null when nothing changed. */
export async function openingFor(data: McpData, principal: McpPrincipal, hub: string, now: Date): Promise<OpeningView | null> {
  if (hub === "manager") {
    if (!data.team || !canReadTeam(principal)) return null;
    const reports = await data.team.reports(principal);
    const [health, approvals] = await Promise.all([Promise.all(reports.map((r) => data.team!.health(principal, r))), data.team.pendingApprovals(principal)]);
    return teamOpening(health, approvals);
  }
  const [facts, guided] = await Promise.all([goalFacts(data, principal, now), data.guided?.(principal)]);
  return goalOpening(facts, guided?.plan);
}

/** The parts of one view. What the goal parts share is read once. */
function fill(data: McpData, principal: McpPrincipal, work: WorkReader, asks: LiveAsk[], now: Date): Promise<Array<FilledPart | string>> {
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
        case "deliverables": return await delivered(data, principal, ask);
        case "chart": return await chart(data, principal, ask, now);
        case "explore": return await explored(data, principal, work, exploreSchema.parse(ask), now);
        case "what_if": return await projected(data, principal, ask, now);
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
  { work = workReader(principal), memory = mongoMemory(principal) }: { work?: WorkReader; memory?: MemoryStore } = {},
): Pick<RunDeps, "names" | "chart" | "look" | "memory" | "fill" | "changeOf" | "undoOf" | "checkArrangement"> {
  return {
    names: (call) => namesFor(data, manager, principal, call),
    chart: (ask) => chart(data, principal, ask, now()),
    fill: (asks) => fill(data, principal, work, asks, now()),
    look: (ask) => look(work, ask, now()),
    memory,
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
