/**
 * mcp_tokens collection — Mongo $jsonSchema validator.
 *
 * Personal access tokens for the MCP endpoint. `tokenHash` is the
 * SHA-256 of the raw bearer token (plaintext is never stored);
 * `revokedAt` flips non-null when the user revokes it in Settings.
 */

import type { Document } from "mongodb";
import { ALL_MCP_SCOPES } from "../types.js";

export const mcpTokensValidator: Document = {
  $jsonSchema: {
    bsonType: "object",
    required: [
      "userId",
      "orgId",
      "tokenHash",
      "prefix",
      "name",
      "scopes",
      "createdAt",
      "lastUsedAt",
      "expiresAt",
      "revokedAt",
    ],
    additionalProperties: true,
    properties: {
      _id: { bsonType: "objectId" },
      userId: { bsonType: "objectId" },
      orgId: { bsonType: "objectId" },
      tokenHash: { bsonType: "string", minLength: 32, maxLength: 128 },
      prefix: { bsonType: "string", minLength: 4, maxLength: 32 },
      name: { bsonType: "string", minLength: 1, maxLength: 80 },
      scopes: {
        bsonType: "array",
        maxItems: 16,
        items: { enum: [...ALL_MCP_SCOPES] },
      },
      createdAt: { bsonType: "date" },
      lastUsedAt: { bsonType: ["date", "null"] },
      lastClient: { bsonType: ["string", "null"], maxLength: 200 },
      expiresAt: { bsonType: ["date", "null"] },
      revokedAt: { bsonType: ["date", "null"] },
    },
  },
};
