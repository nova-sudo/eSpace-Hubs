/**
 * agent_profiles collection — Mongo $jsonSchema validator.
 *
 * One row per (orgId, userId): what the agent remembers for a person and the
 * views they pinned. See `AgentProfile` in ../types.ts. A view's parts are
 * checked by the agent's own schema when it is pinned and each time it opens.
 */

import type { Document } from "mongodb";

const id: Document = { bsonType: "string", minLength: 1, maxLength: 64 };

export const agentProfilesValidator: Document = {
  $jsonSchema: {
    bsonType: "object",
    required: ["orgId", "userId", "updatedAt"],
    additionalProperties: false,
    properties: {
      _id: { bsonType: "objectId" },
      orgId: { bsonType: "objectId" },
      userId: { bsonType: "objectId" },
      memory: {
        bsonType: "array",
        maxItems: 20,
        items: {
          bsonType: "object",
          required: ["id", "text", "at"],
          additionalProperties: false,
          properties: { id, text: { bsonType: "string", minLength: 1, maxLength: 200 }, at: { bsonType: "date" } },
        },
      },
      views: {
        bsonType: "array",
        maxItems: 12,
        items: {
          bsonType: "object",
          required: ["id", "hub", "place", "title", "blocks", "createdAt"],
          additionalProperties: false,
          properties: {
            id,
            hub: { bsonType: "string", minLength: 1, maxLength: 40 },
            place: { enum: ["home", "overview"] },
            title: { bsonType: "string", minLength: 1, maxLength: 120 },
            lead: { bsonType: "string", maxLength: 300 },
            blocks: { bsonType: "array", minItems: 1, maxItems: 8, items: { bsonType: "object" } },
            createdAt: { bsonType: "date" },
          },
        },
      },
      opening: { bsonType: "bool" },
      updatedAt: { bsonType: "date" },
    },
  },
};
