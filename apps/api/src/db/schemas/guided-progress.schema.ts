/**
 * guided_progress collection — Mongo $jsonSchema validator.
 *
 * One row per (orgId, userId): the few things the guided processes in chat
 * can't read off the user's real data. See `GuidedProgress` in ../types.ts.
 */

import type { Document } from "mongodb";

const planAction: Document = {
  bsonType: "object",
  required: ["id", "title", "due", "doneAt"],
  additionalProperties: false,
  properties: {
    id: { bsonType: "string", minLength: 1, maxLength: 64 },
    title: { bsonType: "string", minLength: 1, maxLength: 300 },
    due: { bsonType: ["string", "null"], pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
    doneAt: { bsonType: ["date", "null"] },
  },
};

const planGoal: Document = {
  bsonType: "object",
  required: ["goalId", "tier", "actions"],
  additionalProperties: false,
  properties: {
    goalId: { bsonType: "string", minLength: 1, maxLength: 200 },
    tier: { enum: ["not_achieved", "achieved", "over_achieved", "role_model"] },
    actions: { bsonType: "array", maxItems: 20, items: planAction },
  },
};

export const guidedProgressValidator: Document = {
  $jsonSchema: {
    bsonType: "object",
    required: ["orgId", "userId", "updatedAt"],
    additionalProperties: false,
    properties: {
      _id: { bsonType: "objectId" },
      orgId: { bsonType: "objectId" },
      userId: { bsonType: "objectId" },
      tools: { bsonType: "array", maxItems: 10, items: { bsonType: "string", maxLength: 64 } },
      skipped: { bsonType: "object", additionalProperties: { bsonType: "date" } },
      plan: {
        bsonType: "object",
        required: ["status", "goals"],
        additionalProperties: false,
        properties: {
          status: { enum: ["draft", "active"] },
          goals: { bsonType: "array", maxItems: 50, items: planGoal },
        },
      },
      updatedAt: { bsonType: "date" },
    },
  },
};
