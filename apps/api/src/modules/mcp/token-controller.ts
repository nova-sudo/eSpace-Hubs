/**
 * /api/v1/mcp-tokens — the browser side of MCP access. A signed-in user
 * lists, creates and revokes the personal access tokens their AI
 * assistants use against /api/v1/mcp. The plaintext token is returned
 * exactly once, by POST.
 */

import type { NextFunction, Request, Response } from "express";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { getMcpTokensCollection, getUsersCollection } from "../../db/collections.js";
import type { McpToken } from "../../db/types.js";
import { networkMeta, writeAudit } from "../../lib/audit.js";
import { HttpError } from "../../middleware/error-handler.js";
import { managesTeam } from "./team-access.js";
import { MAX_ACTIVE_TOKENS, generateMcpToken, scopesForAccess } from "./tokens.js";

export const createTokenSchema = z.object({
  name: z.string().trim().min(1).max(80),
  /** Days until expiry; null = never. */
  expiresInDays: z.union([z.literal(30), z.literal(90), z.literal(365), z.null()]).default(90),
  /** "read" = look only; "read_write" = can also create and change data. */
  access: z.enum(["read", "read_write"]).default("read"),
  /** Include the manager's own direct reports. */
  team: z.boolean().default(false),
});

export interface PublicMcpToken {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  createdAt: string;
  lastUsedAt: string | null;
  lastClient: string | null;
  expiresAt: string | null;
}

export function toPublicToken(row: McpToken): PublicMcpToken {
  return {
    id: row._id.toHexString(),
    name: row.name,
    prefix: row.prefix,
    scopes: [...row.scopes],
    createdAt: row.createdAt.toISOString(),
    lastUsedAt: row.lastUsedAt ? row.lastUsedAt.toISOString() : null,
    lastClient: row.lastClient ?? null,
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
  };
}

function requireSession(req: Request) {
  const session = req.session;
  if (!session) throw new HttpError(401, "unauthenticated", "Login required.");
  return session;
}

/** Active = not revoked and not past its expiry. */
function activeFilter(orgId: ObjectId, userId: ObjectId, now: Date) {
  return {
    orgId,
    userId,
    revokedAt: null,
    $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
  };
}

export async function listTokensHandler(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const session = requireSession(req);
    const col = await getMcpTokensCollection();
    const rows = await col
      .find(activeFilter(session.orgId, session.userId, new Date()))
      .sort({ createdAt: -1 })
      .limit(MAX_ACTIVE_TOKENS)
      .toArray();
    res.json({ tokens: rows.map(toPublicToken) });
  } catch (err) {
    next(err);
  }
}

export async function createTokenHandler(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const session = requireSession(req);
    const payload = createTokenSchema.parse(req.body);
    if (payload.team) {
      const user = await getUsersCollection().then((c) =>
        c.findOne({ _id: session.userId, orgId: session.orgId }),
      );
      if (!user || !managesTeam(user)) {
        throw new HttpError(403, "forbidden", "Only managers can create a token with team access.");
      }
    }
    const col = await getMcpTokensCollection();
    const now = new Date();
    const active = await col.countDocuments(activeFilter(session.orgId, session.userId, now));
    if (active >= MAX_ACTIVE_TOKENS) {
      throw new HttpError(
        409,
        "too_many_tokens",
        `You already have ${MAX_ACTIVE_TOKENS} active tokens. Revoke one first.`,
      );
    }
    const { plaintext, hash, prefix } = generateMcpToken();
    const row: McpToken = {
      _id: new ObjectId(),
      userId: session.userId,
      orgId: session.orgId,
      tokenHash: hash,
      prefix,
      name: payload.name,
      scopes: scopesForAccess(payload.access === "read_write", payload.team),
      createdAt: now,
      lastUsedAt: null,
      lastClient: null,
      expiresAt:
        payload.expiresInDays === null
          ? null
          : new Date(now.getTime() + payload.expiresInDays * 24 * 60 * 60 * 1000),
      revokedAt: null,
    };
    await col.insertOne(row);
    await writeAudit({
      orgId: session.orgId,
      actorUserId: session.userId,
      actorRole: session.role,
      action: "mcp.token_create",
      targetType: "mcp_token",
      targetId: row._id.toHexString(),
      before: null,
      after: { name: row.name, prefix: row.prefix, scopes: row.scopes, expiresAt: row.expiresAt },
      ...networkMeta(req),
    });
    res.status(201).json({ token: plaintext, ...toPublicToken(row) });
  } catch (err) {
    next(err);
  }
}

export async function revokeTokenHandler(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const session = requireSession(req);
    const id = String(req.params.id ?? "");
    if (!ObjectId.isValid(id)) throw new HttpError(404, "not_found", "No such token.");
    const col = await getMcpTokensCollection();
    const result = await col.findOneAndUpdate(
      { _id: new ObjectId(id), orgId: session.orgId, userId: session.userId, revokedAt: null },
      { $set: { revokedAt: new Date() } },
    );
    if (!result) throw new HttpError(404, "not_found", "No such token.");
    await writeAudit({
      orgId: session.orgId,
      actorUserId: session.userId,
      actorRole: session.role,
      action: "mcp.token_revoke",
      targetType: "mcp_token",
      targetId: id,
      before: { name: result.name, prefix: result.prefix },
      after: null,
      ...networkMeta(req),
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
}
