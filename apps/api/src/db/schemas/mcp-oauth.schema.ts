/**
 * mcp_oauth_clients + mcp_oauth_grants — Mongo $jsonSchema validators.
 *
 * OAuth sign-in for the MCP endpoint: clients registered by dynamic
 * client registration, and one grant per authorization (consent request
 * → code → issued tokens). Every grant secret is stored as SHA-256 only.
 */

import type { Document } from "mongodb";
import { ALL_MCP_SCOPES } from "../types.js";

const hash = { bsonType: ["string", "null"], minLength: 32, maxLength: 128 };
const scopes = { bsonType: "array", maxItems: 16, items: { enum: [...ALL_MCP_SCOPES] } };

export const mcpOAuthClientsValidator: Document = {
  $jsonSchema: {
    bsonType: "object",
    required: ["clientId", "info", "createdAt"],
    additionalProperties: true,
    properties: {
      _id: { bsonType: "objectId" },
      clientId: { bsonType: "string", minLength: 8, maxLength: 200 },
      info: { bsonType: "object" },
      createdAt: { bsonType: "date" },
    },
  },
};

export const mcpOAuthGrantsValidator: Document = {
  $jsonSchema: {
    bsonType: "object",
    required: [
      "stage",
      "clientId",
      "clientName",
      "redirectUri",
      "codeChallenge",
      "requestedScopes",
      "scopes",
      "createdAt",
      "expiresAt",
      "revokedAt",
    ],
    additionalProperties: true,
    properties: {
      _id: { bsonType: "objectId" },
      stage: { enum: ["pending", "code", "active"] },
      clientId: { bsonType: "string", minLength: 8, maxLength: 200 },
      clientName: { bsonType: "string", minLength: 1, maxLength: 200 },
      redirectUri: { bsonType: "string", minLength: 1, maxLength: 2000 },
      codeChallenge: { bsonType: "string", minLength: 16, maxLength: 200 },
      state: { bsonType: ["string", "null"], maxLength: 2000 },
      requestedScopes: scopes,
      resource: { bsonType: ["string", "null"], maxLength: 2000 },
      requestHash: hash,
      codeHash: hash,
      accessHash: hash,
      refreshHash: hash,
      accessExpiresAt: { bsonType: ["date", "null"] },
      userId: { bsonType: ["objectId", "null"] },
      orgId: { bsonType: ["objectId", "null"] },
      scopes,
      createdAt: { bsonType: "date" },
      approvedAt: { bsonType: ["date", "null"] },
      lastUsedAt: { bsonType: ["date", "null"] },
      lastClient: { bsonType: ["string", "null"], maxLength: 200 },
      expiresAt: { bsonType: "date" },
      revokedAt: { bsonType: ["date", "null"] },
    },
  },
};
