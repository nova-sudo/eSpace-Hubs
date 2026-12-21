/**
 * Resolve `Authorization: Bearer esh_mcp_…` into the principal every MCP
 * tool runs as. Custody mirrors companion devices
 * (modules/companion/bearer-auth.ts): only the token's SHA-256 is stored.
 * A token is refused when it is revoked, expired, or its user is no
 * longer active.
 */

import {
  getMcpTokensCollection,
  getUsersCollection,
} from "../../db/collections.js";
import { logger } from "../../lib/logger.js";
import {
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

  const tokens = await getMcpTokensCollection();
  const row = await tokens.findOne({ tokenHash: hashMcpToken(plaintext) });
  const now = new Date();
  if (!row || !isTokenUsable(row, now)) return null;

  const users = await getUsersCollection();
  const user = await users.findOne({ _id: row.userId, orgId: row.orgId });
  if (!user || !isUserAllowed(user)) return null;

  const key = row._id.toHexString();
  const last = lastUsedTouch.get(key) ?? 0;
  if (now.getTime() - last >= LAST_USED_THROTTLE_MS) {
    lastUsedTouch.set(key, now.getTime());
    void tokens
      .updateOne(
        { _id: row._id },
        { $set: { lastUsedAt: now, ...(clientName ? { lastClient: clientName.slice(0, 200) } : {}) } },
      )
      .catch((err: unknown) => {
        logger.warn(
          { err: err instanceof Error ? err.message : String(err) },
          "[mcp.token] lastUsedAt bump failed",
        );
      });
  }

  return {
    userId: row.userId,
    orgId: row.orgId,
    user,
    tokenId: row._id,
    scopes: row.scopes,
  };
}
