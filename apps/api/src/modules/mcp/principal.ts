/**
 * Resolve `Authorization: Bearer esh_mcp_…` (personal token) or
 * `esh_mco_…` (OAuth access token) into the principal every MCP tool runs as. Custody mirrors companion devices
 * (modules/companion/bearer-auth.ts): only the token's SHA-256 is stored.
 * A token is refused when it is revoked, expired, or its user is no
 * longer active.
 */

import type { ObjectId } from "mongodb";
import {
  getMcpOAuthGrantsCollection,
  getMcpTokensCollection,
  getUsersCollection,
} from "../../db/collections.js";
import type { McpScope } from "../../db/types.js";
import { logger } from "../../lib/logger.js";
import { mongoGrantStore } from "./oauth-store.js";
import {
  OAUTH_ACCESS_PREFIX,
  hashMcpToken,
  isTokenUsable,
  isUserAllowed,
  parseBearerToken,
  type McpPrincipal,
} from "./tokens.js";

const LAST_USED_THROTTLE_MS = 60 * 1000;
const lastUsedTouch = new Map<string, number>();

/**
 * Resolve `Authorization: Bearer esh_mcp_…` into a principal, or null.
 * `clientName` (from the MCP client's self-report) is recorded on the
 * token row so Settings can show which app last used it.
 */
export async function resolveMcpPrincipal(
  authorization: unknown,
  clientName: string | null = null,
): Promise<McpPrincipal | null> {
  const plaintext = parseBearerToken(authorization);
  if (!plaintext) return null;

  const now = new Date();
  const hash = hashMcpToken(plaintext);
  let row: { _id: ObjectId; userId: ObjectId; orgId: ObjectId; scopes: McpScope[] } | null = null;
  let touch: (set: Record<string, unknown>) => Promise<unknown>;

  if (plaintext.startsWith(OAUTH_ACCESS_PREFIX)) {
    // An access token from MCP sign-in (OAuth): the grant must be active,
    // unrevoked, and its 1-hour access token still live.
    const grant = await mongoGrantStore.findByAccess(hash, now);
    if (grant?.userId && grant.orgId) {
      row = { _id: grant._id, userId: grant.userId, orgId: grant.orgId, scopes: grant.scopes };
    }
    touch = (set) => getMcpOAuthGrantsCollection().then((c) => c.updateOne({ _id: grant!._id }, { $set: set }));
  } else {
    const tokens = await getMcpTokensCollection();
    const t = await tokens.findOne({ tokenHash: hash });
    if (t && isTokenUsable(t, now)) row = t;
    touch = (set) => tokens.updateOne({ _id: t!._id }, { $set: set });
  }
  if (!row) return null;

  const users = await getUsersCollection();
  const user = await users.findOne({ _id: row.userId, orgId: row.orgId });
  if (!user || !isUserAllowed(user)) return null;

  const key = row._id.toHexString();
  const last = lastUsedTouch.get(key) ?? 0;
  if (now.getTime() - last >= LAST_USED_THROTTLE_MS) {
    lastUsedTouch.set(key, now.getTime());
    void touch({ lastUsedAt: now, ...(clientName ? { lastClient: clientName.slice(0, 200) } : {}) }).catch(
      (err: unknown) => {
        logger.warn(
          { err: err instanceof Error ? err.message : String(err) },
          "[mcp.token] lastUsedAt bump failed",
        );
      },
    );
  }

  return {
    userId: row.userId,
    orgId: row.orgId,
    user,
    tokenId: row._id,
    scopes: row.scopes,
  };
}
