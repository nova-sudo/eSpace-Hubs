/**
 * What a run needs to know about the person, read through the same data layer
 * as the tools. routes.ts gives it the database, replay.test.ts a made-up person.
 */

import { readingSource, specVariant } from "../manager/goal-health.js";
import type { McpData } from "../mcp/data.js";
import { savedReadings } from "../mcp/timeline.js";
import type { McpPrincipal } from "../mcp/tokens.js";
import type { ChartAsk } from "./app-tools.js";
import { arrangeFacts, checkArrangement, dayIn, type Arrangement } from "./arrange.js";
import { changeOf, undoOf } from "./changes.js";
import { chartWords, deliveryChart, goalChart, type DeliveryMeasure } from "./charts.js";
import type { RunInput } from "./input.js";
import type { Chart, RunDeps } from "./run.js";
import { actionTitles } from "./tools.js";

/** Every saved week a person can have on the page: years of them. */
const MAX_WEEKS = 200;
/** More saves than a year of weekly entries with their corrections. */
const CHART_ENTRIES = 2000;

async function goalTitles(data: McpData, principal: McpPrincipal): Promise<Map<string, string>> {
  const tree = await data.goalTree(principal);
  const titles = new Map<string, string>();
  for (const l1 of [...tree.l1s, ...tree.assigned]) {
    titles.set(l1.id, l1.title);
    for (const l2 of l1.l2s ?? []) titles.set(l2.id, l2.title);
  }
  return titles;
}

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

export function personData(
  data: McpData,
  principal: McpPrincipal,
  { timeZone, goalId: openGoal }: RunInput["forwardedProps"],
  now: () => Date = () => new Date(),
): Pick<RunDeps, "names" | "chart" | "changeOf" | "undoOf" | "checkArrangement"> {
  return {
    names: async () => {
      const none = () => new Map<string, string>();
      const [goal, action] = await Promise.all([
        goalTitles(data, principal).catch(none),
        (async () => actionTitles((await data.guided?.(principal))?.plan ?? null))().catch(none),
      ]);
      return { goal, action };
    },
    chart: (ask) => chart(data, principal, ask, now()),
    changeOf: (name, args) => changeOf(data, principal, name, args, now()),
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
