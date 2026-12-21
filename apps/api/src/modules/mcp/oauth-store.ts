/**
 * Mongo `GrantStore` for MCP OAuth: registered clients in
 * mcp_oauth_clients, authorizations in mcp_oauth_grants. Each stage move
 * is one conditional update, so a code or refresh token is spent once
 * even under concurrent requests.
 */

import type { ObjectId } from "mongodb";
import type { OAuthClientInformationFull } from "@modelcontextprotocol/sdk/shared/auth.js";
import {
  getMcpOAuthClientsCollection,
  getMcpOAuthGrantsCollection,
} from "../../db/collections.js";
import type { McpOAuthGrant } from "../../db/types.js";
import type { GrantStore } from "./oauth-provider.js";

const live = (now: Date) => ({ expiresAt: { $gt: now } });

export const mongoGrantStore: GrantStore = {
  async getClient(clientId) {
    const row = await getMcpOAuthClientsCollection().then((c) => c.findOne({ clientId }));
    return row ? (row.info as OAuthClientInformationFull) : undefined;
  },

  async saveClient(info) {
    await getMcpOAuthClientsCollection().then((c) =>
      c.insertOne({
        clientId: info.client_id,
        info: info as unknown as Record<string, unknown>,
        createdAt: new Date(),
      } as never),
    );
  },

  async insertGrant(grant) {
    await getMcpOAuthGrantsCollection().then((c) => c.insertOne(grant as never));
  },

  findPending(requestHash, now) {
    return getMcpOAuthGrantsCollection().then((c) =>
      c.findOne({ requestHash, stage: "pending", ...live(now) }),
    );
  },

  approve(requestHash, now, set) {
    return getMcpOAuthGrantsCollection().then((c) =>
      c.findOneAndUpdate(
        { requestHash, stage: "pending", ...live(now) },
        {
          $set: {
            stage: "code",
            userId: set.userId,
            orgId: set.orgId,
            scopes: set.scopes,
            codeHash: set.codeHash,
            approvedAt: now,
            expiresAt: set.expiresAt,
            requestHash: null,
          },
        },
        { returnDocument: "after" },
      ),
    );
  },

  deny(requestHash, now) {
    return getMcpOAuthGrantsCollection().then((c) =>
      c.findOneAndDelete({ requestHash, stage: "pending", ...live(now) }),
    );
  },

  findCode(codeHash, clientId, now) {
    return getMcpOAuthGrantsCollection().then((c) =>
      c.findOne({ codeHash, clientId, stage: "code", revokedAt: null, ...live(now) }),
    );
  },

  redeemCode(codeHash, clientId, now, t) {
    return getMcpOAuthGrantsCollection().then((c) =>
      c.findOneAndUpdate(
        { codeHash, clientId, stage: "code", revokedAt: null, ...live(now) },
        {
          $set: {
            stage: "active",
            codeHash: null,
            accessHash: t.accessHash,
            refreshHash: t.refreshHash,
            accessExpiresAt: t.accessExpiresAt,
            expiresAt: t.expiresAt,
          },
        },
        { returnDocument: "after" },
      ),
    );
  },

  rotateRefresh(refreshHash, clientId, now, t, requiredScopes) {
    return getMcpOAuthGrantsCollection().then((c) =>
      c.findOneAndUpdate(
        {
          refreshHash,
          clientId,
          stage: "active",
          revokedAt: null,
          ...live(now),
          ...(requiredScopes.length > 0 ? { scopes: { $all: requiredScopes } } : {}),
        },
        {
          $set: {
            accessHash: t.accessHash,
            refreshHash: t.refreshHash,
            accessExpiresAt: t.accessExpiresAt,
            expiresAt: t.expiresAt,
          },
        },
        { returnDocument: "after" },
      ),
    );
  },

  findByAccess(accessHash, now) {
    return getMcpOAuthGrantsCollection().then((c) =>
      c.findOne({ accessHash, stage: "active", revokedAt: null, accessExpiresAt: { $gt: now }, ...live(now) }),
    );
  },

  async revokeByToken(hash, clientId, now) {
    await getMcpOAuthGrantsCollection().then((c) =>
      c.updateOne(
        { clientId, revokedAt: null, $or: [{ accessHash: hash }, { refreshHash: hash }] },
        { $set: { revokedAt: now } },
      ),
    );
  },
};

// ─── Settings → AI assistants: connected apps ───────────────────────

export interface PublicConnection {
  id: string;
  clientName: string;
  scopes: string[];
  connectedAt: string | null;
  lastUsedAt: string | null;
  lastClient: string | null;
  expiresAt: string;
}

export function toPublicConnection(g: McpOAuthGrant): PublicConnection {
  return {
    id: g._id.toHexString(),
    clientName: g.clientName,
    scopes: [...g.scopes],
    connectedAt: g.approvedAt ? g.approvedAt.toISOString() : null,
    lastUsedAt: g.lastUsedAt ? g.lastUsedAt.toISOString() : null,
    lastClient: g.lastClient ?? null,
    expiresAt: g.expiresAt.toISOString(),
  };
}

export async function listConnections(orgId: ObjectId, userId: ObjectId, now: Date): Promise<McpOAuthGrant[]> {
  const c = await getMcpOAuthGrantsCollection();
  return c
    .find({ orgId, userId, stage: "active", revokedAt: null, ...live(now) })
    .sort({ approvedAt: -1 })
    .limit(50)
    .toArray();
}

export async function revokeConnection(
  orgId: ObjectId,
  userId: ObjectId,
  id: ObjectId,
  now: Date,
): Promise<McpOAuthGrant | null> {
  const c = await getMcpOAuthGrantsCollection();
  return c.findOneAndUpdate(
    { _id: id, orgId, userId, stage: "active", revokedAt: null },
    { $set: { revokedAt: now } },
    { returnDocument: "after" },
  );
}
