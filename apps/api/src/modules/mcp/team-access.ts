/**
 * Who may reach team data over MCP, in one place. Every manager tool goes
 * through this file and nothing else decides.
 *
 * Two conditions, both checked on every call:
 *   1. the token carries the team scope (`team:read`, or `team:write` to
 *      change something), which the user chose when connecting;
 *   2. the user holds `manager.team.view` right now. The principal's user
 *      row is read fresh per request, so losing the manager role closes
 *      access at once, whatever the token says.
 *
 * Which people: the website's own boundary, `resolveReportFor` — direct
 * reports in the caller's org, everyone else a 404.
 */

import { CAPABILITIES } from "@espace-devhub/shared/capabilities";
import { getUsersCollection } from "../../db/collections.js";
import type { User } from "../../db/types.js";
import { effectiveCapabilities } from "../../lib/user-roles.js";
import { HttpError } from "../../middleware/error-handler.js";
import { resolveReportFor, type FindOrgUser } from "../manager/resolve-report.js";
import type { McpPrincipal } from "./tokens.js";

/** The user holds the capability the website's manager routes require. */
export function managesTeam(user: Pick<User, "role"> & { roles?: User["roles"] }): boolean {
  return effectiveCapabilities(user).has(CAPABILITIES.MANAGER_TEAM_VIEW);
}

export function canReadTeam(p: McpPrincipal): boolean {
  return p.scopes.includes("team:read") && managesTeam(p.user);
}

export function canWriteTeam(p: McpPrincipal): boolean {
  return p.scopes.includes("team:write") && canReadTeam(p);
}

/** Throws 403 unless this caller may read (or, with `write`, change) team data. */
export function assertTeamAccess(p: McpPrincipal, options: { write?: boolean } = {}): void {
  if (options.write ? canWriteTeam(p) : canReadTeam(p)) return;
  throw new HttpError(
    403,
    "forbidden",
    managesTeam(p.user)
      ? `This connection doesn't include ${options.write ? "changes to your team" : "your team"}. Reconnect eSpace Hubs and tick "Include my team".`
      : "Only managers can see team data.",
  );
}

const findOrgUser: FindOrgUser = (query) => getUsersCollection().then((c) => c.findOne(query));

/** The caller's own direct report, or the website's 404. */
export async function resolveTeamReport(
  p: McpPrincipal,
  userId: string,
  options: { write?: boolean; findUser?: FindOrgUser } = {},
): Promise<User> {
  assertTeamAccess(p, options);
  return resolveReportFor({ orgId: p.orgId, userId: p.userId }, userId, options.findUser ?? findOrgUser);
}
