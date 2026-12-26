/**
 * What the ids in a call stand for, so a confirmation says "Ask two people
 * for feedback" and not an id. Only what the call mentions is looked up, with
 * the person's own reads, so an id they may not see stays an id.
 */

import type { McpData } from "../mcp/data.js";
import type { McpManagerActions } from "../mcp/manager-actions.js";
import { entryInWords } from "../mcp/submissions.js";
import type { McpPrincipal } from "../mcp/tokens.js";
import { actionTitles, type Names } from "./tools.js";

export interface NamedCall {
  name: string;
  args: Record<string, unknown>;
}

const ENTRIES = 2000;
const EVIDENCE = 500;

const str = (v: unknown) => (typeof v === "string" ? v : "");

/** Every goal's title by id, shared goals included. */
export async function goalTitles(data: McpData, p: McpPrincipal): Promise<Map<string, string>> {
  const tree = await data.goalTree(p);
  const titles = new Map<string, string>();
  for (const l1 of [...tree.l1s, ...tree.assigned]) {
    titles.set(l1.id, l1.title);
    for (const l2 of l1.l2s ?? []) titles.set(l2.id, l2.title);
  }
  return titles;
}

/** The names behind one call's ids, by what the argument is called. A lookup that fails leaves the ids as they are. */
export async function namesFor(data: McpData, manager: McpManagerActions, p: McpPrincipal, call: NamedCall): Promise<Names> {
  const { name, args } = call;
  const sent = JSON.stringify(args);
  const has = (key: string) => new RegExp(`"${key}s?":`).test(sent);
  const names: Record<string, ReadonlyMap<string, string>> = {};
  const look = async (key: string, find: () => Promise<Iterable<readonly [string, string]>>) => {
    try {
      names[key] = new Map(await find());
    } catch {
      /* the ids are shown instead */
    }
  };

  const lookups: Array<Promise<void>> = [look("goal", () => goalTitles(data, p))];
  if (has("action_id") || name === "remove_from_plan") {
    lookups.push(look("action", async () => actionTitles((await data.guided!(p)).plan ?? null)));
  }
  if (has("entry_id")) {
    lookups.push(
      look("entry", async () => {
        const goalId = str(args.goal_id);
        const [spec, entries] = await Promise.all([data.goalSpec(p, goalId), data.goalInputs(p, goalId, ENTRIES)]);
        return entries.map((e) => [e.id, entryInWords(spec, e)] as const);
      }),
    );
  }
  if (has("evidence_id")) {
    lookups.push(
      look("evidence", async () =>
        (await data.listEvidence(p, EVIDENCE)).map((e) => [e.id, `${e.ref} ${e.title}`.trim() + (e.impact ? ` (${e.impact})` : "")] as const),
      ),
    );
  }
  if (has("link_id")) {
    lookups.push(
      look("link", async () =>
        (await data.githubStatus!(p, null)).flatMap((g) =>
          g.periods.flatMap((w) => (w.issue ? [[w.issue.linkId, `${w.issue.repo}#${w.issue.number ?? "?"}, ${w.label} of ${g.title}`] as const] : [])),
        ),
      ),
    );
  }
  if (has("claim_id") && data.claims) {
    lookups.push(look("claim", async () => (await data.claims!(p)).map((c) => [c.id, `${c.subjectLabel}: ${c.text}`] as const)));
  }
  if (has("user_id") && typeof args.user_id === "string") {
    const userId = args.user_id;
    const report = manager.notes(p, userId);
    lookups.push(
      look("user", async () => [[userId, (await report).report]]),
      look("note", async () => (await report).notes.map((n) => [n.id, n.body] as const)),
    );
  }
  if (has("shared_goal_id")) {
    lookups.push(
      look("shared goal", async () =>
        (await manager.sharedGoals(p)).map((g) => [g.id, `${g.title} (${g.people} ${g.people === 1 ? "person has" : "people have"} it)`] as const),
      ),
    );
  }
  await Promise.all(lookups);

  if (name === "remove_from_plan" && has("goal_id")) {
    // Taking a goal out takes its actions too, so the person sees which.
    await look("goal", async () => {
      const plan = (await data.guided!(p)).plan;
      return (plan?.goals ?? []).map((g) => {
        const title = names.goal?.get(g.goalId) ?? g.goalId;
        return [g.goalId, `${title}, with ${g.actions.map((a) => `"${a.title}"`).join(", ")}`] as const;
      });
    });
  }
  return names;
}
