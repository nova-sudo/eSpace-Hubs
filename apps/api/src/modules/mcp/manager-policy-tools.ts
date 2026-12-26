/**
 * A manager's tier policies from an assistant: the levels written for a Goal
 * Code, which every goal with that code is graded by, across the org. The
 * rules, the audit row and the notice to the people affected are the
 * website's (manager/tier-policies.ts).
 */

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import type { TierCriteria } from "../../db/types.js";
import { HttpError } from "../../middleware/error-handler.js";
import type { GoalCodeRow, PolicyJson } from "../manager/tier-policies.js";
import { LADDER_ROW } from "./manager-action-views.js";
import type { McpManagerActions } from "./manager-actions.js";
import { canReadTeam, canWriteTeam } from "./team-access.js";
import type { McpPrincipal } from "./tokens.js";

type Run = <A>(tool: string, body: (args: A) => Promise<unknown>) => (args: A) => Promise<CallToolResult>;

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const;
const CHANGES = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false } as const;

type Level = keyof typeof LADDER_ROW;
export const LEVELS = Object.keys(LADDER_ROW) as Level[];
const level = z.string().trim().max(600).nullable().optional();
const ladder = z.object({ not_achieved: level, achieved: level, over_achieved: level, role_model: level }).strict();
export type LevelEdit = z.infer<typeof ladder>;

const code = z.string().trim().min(1).max(200).describe("The Goal Code, exactly as list_tier_policies shows it.");
const year = z.string().regex(/^\d{4}$/, "Use the year, like 2026.").optional().describe("The review year. Defaults to this one.");

export const levelsOf = (t: TierCriteria | null) =>
  t && Object.fromEntries(LEVELS.map((k) => [k, t[LADDER_ROW[k]] ?? null]));

/** The stored ladder with only the named levels replaced: a save writes all four. */
export function mergeLevels(current: TierCriteria | null, edit: LevelEdit | undefined): TierCriteria | null | undefined {
  if (!edit || Object.keys(edit).length === 0) return undefined;
  const out: TierCriteria = { notAchieved: null, achieved: null, overAchieved: null, roleModel: null, ...current };
  for (const k of LEVELS) if (edit[k] !== undefined) out[LADDER_ROW[k]] = edit[k] || null;
  return Object.values(out).some(Boolean) ? out : null;
}

const view = (p: PolicyJson) => ({
  code: p.code, year: p.cycleKey, levels: levelsOf(p.finalTiers), levelsPerPeriod: levelsOf(p.cadenceTiers), updatedAt: p.updatedAt,
});

export const samePolicy = (p: PolicyJson, wanted: string, at: string | null) =>
  p.code.toLowerCase() === wanted.trim().toLowerCase() && p.cycleKey === at;

function known(codes: GoalCodeRow[], wanted: string): GoalCodeRow {
  const found = codes.find((c) => c.code.toLowerCase() === wanted.trim().toLowerCase());
  if (!found) throw new HttpError(404, "not_found", `No goal has the code "${wanted}". Use list_tier_policies to see the codes in use.`);
  return found;
}

export function registerManagerPolicyTools(
  server: McpServer, principal: McpPrincipal, run: Run, { actions, now }: { actions: McpManagerActions; now: () => Date },
): void {
  if (!canReadTeam(principal) || !actions.policies) return;
  const thisYear = () => String(now().getUTCFullYear());

  server.registerTool(
    "list_tier_policies",
    {
      title: "Levels by goal code",
      description:
        "For managers: the levels written for each Goal Code (what not achieved, achieved, over achieved and role model mean), and the codes in use with how many goals and people each covers. They apply to everyone in the org whose goal has the code, not only to this manager's team.",
      inputSchema: {},
      annotations: READ_ONLY,
    },
    run("list_tier_policies", async () => {
      const { policies, codes } = await actions.policies!(principal);
      return { year: thisYear(), policies: policies.map(view), codes };
    }),
  );

  if (!canWriteTeam(principal)) return;

  server.registerTool(
    "set_tier_policy",
    {
      title: "Write the levels for a goal code",
      description:
        "For managers: write or change the levels every goal with one Goal Code is graded by. Pass only the levels that change, in the manager's own words; null clears one. levels are for the whole goal, levels_per_period for each week, month or quarter. Everyone affected is told, across the org.",
      inputSchema: { code, year, levels: ladder.optional(), levels_per_period: ladder.optional() },
      annotations: CHANGES,
    },
    run("set_tier_policy", async (a: { code: string; year?: string; levels?: LevelEdit; levels_per_period?: LevelEdit }) => {
      const { policies, codes } = await actions.policies!(principal);
      const target = known(codes, a.code);
      const at = a.year ?? thisYear();
      const current = policies.find((p) => samePolicy(p, target.code, at));
      const finalTiers = mergeLevels(current?.finalTiers ?? null, a.levels);
      const cadenceTiers = mergeLevels(current?.cadenceTiers ?? null, a.levels_per_period);
      if (finalTiers === undefined && cadenceTiers === undefined) {
        throw new HttpError(400, "validation_error", "Say which level to change, and what it should say.");
      }
      const saved = await actions.setPolicy!(principal, target.code, at, { finalTiers, cadenceTiers });
      return { saved: true, ...view(saved), appliesTo: { goals: target.goals, people: target.people } };
    }),
  );

  server.registerTool(
    "remove_tier_policy",
    {
      title: "Remove the levels for a goal code",
      description: "For managers: remove the levels written for one Goal Code. Its goals go back to their own levels, and everyone affected is told.",
      inputSchema: { code, year },
      annotations: CHANGES,
    },
    run("remove_tier_policy", async (a: { code: string; year?: string }) => {
      const { policies } = await actions.policies!(principal);
      const found = policies.find((p) => samePolicy(p, a.code, a.year ?? thisYear())) ?? (a.year ? undefined : policies.find((p) => samePolicy(p, a.code, null)));
      if (!found) throw new HttpError(404, "not_found", "No levels are written for that code and year.");
      await actions.removePolicy!(principal, found.code, found.cycleKey);
      return { removed: true, code: found.code, year: found.cycleKey };
    }),
  );
}
