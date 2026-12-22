/**
 * MCP personal access tokens — minting, hashing and validity rules.
 * Pure (no IO); `principal.ts` does the lookup.
 *
 * Custody mirrors companion devices (modules/companion/bearer-auth.ts):
 * the plaintext is returned once at creation and only its SHA-256 is
 * stored. A token is refused when it is revoked, expired, or its user is
 * no longer active — the same accounts that `requireAuth` would let in.
 */

import { createHash, randomBytes } from "node:crypto";
import type { ObjectId } from "mongodb";
import type { McpScope, McpToken, User } from "../../db/types.js";

/** Every token starts with this, so it is recognisable in a leak scan. */
export const MCP_TOKEN_PREFIX = "esh_mcp_";
/** OAuth access tokens issued through MCP sign-in (oauth-provider.ts). */
export const OAUTH_ACCESS_PREFIX = "esh_mco_";
/** Leading characters kept in clear for the Settings list. */
const DISPLAY_PREFIX_LENGTH = MCP_TOKEN_PREFIX.length + 6;
/** Active tokens one user may hold at once. */
export const MAX_ACTIVE_TOKENS = 20;

export interface McpPrincipal {
  userId: ObjectId;
  orgId: ObjectId;
  user: User;
  tokenId: ObjectId;
  scopes: McpScope[];
}

/** The scopes behind the two choices a user makes: allow changes, include my team. */
export function scopesForAccess(write: boolean, team: boolean): McpScope[] {
  return [
    "goals:read",
    ...(write ? (["goals:write"] as const) : []),
    ...(team ? (["team:read"] as const) : []),
    ...(team && write ? (["team:write"] as const) : []),
  ];
}

export function hashMcpToken(plaintext: string): string {
  return createHash("sha256").update(plaintext, "utf8").digest("base64url");
}

export function generateMcpToken(): { plaintext: string; hash: string; prefix: string } {
  const plaintext = MCP_TOKEN_PREFIX + randomBytes(32).toString("base64url");
  return {
    plaintext,
    hash: hashMcpToken(plaintext),
    prefix: plaintext.slice(0, DISPLAY_PREFIX_LENGTH),
  };
}

/**
 * Pull an MCP token out of an `Authorization` header value: a personal
 * token (`esh_mcp_…`) or an OAuth access token (`esh_mco_…`). Returns
 * null for anything else, so a session cookie or a companion token can
 * never be mistaken for one.
 */
export function parseBearerToken(header: unknown): string | null {
  if (typeof header !== "string") return null;
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  if (!match) return null;
  const token = match[1]!;
  if (!token.startsWith(MCP_TOKEN_PREFIX) && !token.startsWith(OAUTH_ACCESS_PREFIX)) return null;
  if (token.length < MCP_TOKEN_PREFIX.length + 32 || token.length > 200) return null;
  return token;
}

/** Whether a stored token row may be used right now. */
export function isTokenUsable(row: Pick<McpToken, "revokedAt" | "expiresAt">, now: Date): boolean {
  if (row.revokedAt) return false;
  if (row.expiresAt && row.expiresAt.getTime() <= now.getTime()) return false;
  return true;
}

/** Users a token may act for: fully active accounts only. */
export function isUserAllowed(user: Pick<User, "status">): boolean {
  return user.status === "active";
}

