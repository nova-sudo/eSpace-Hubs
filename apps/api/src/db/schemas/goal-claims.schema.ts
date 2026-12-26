/**
 * goal_claims collection — Mongo $jsonSchema validator.
 *
 * What a person says about a number the app reads by itself: a part no tool
 * can show (on-call cover), an explanation, or a defect that wasn't theirs.
 * It counts only once their manager confirms it (modules/goal-claims).
 */

import type { Document } from "mongodb";

export const goalClaimsValidator: Document = {
  $jsonSchema: {
    bsonType: "object",
    required: [
      "orgId", "userId", "goalId", "kind", "subject", "subjectLabel", "text", "url", "period", "status", "decision", "createdAt", "updatedAt",
    ],
    additionalProperties: false,
    properties: {
      _id: { bsonType: "objectId" },
      orgId: { bsonType: "objectId" },
      userId: { bsonType: "objectId" },
      goalId: { bsonType: "string", minLength: 1, maxLength: 200 },
      kind: { enum: ["part", "explanation", "defect"] },
      subject: { bsonType: "string", maxLength: 300 },
      subjectLabel: { bsonType: "string", minLength: 1, maxLength: 300 },
      text: { bsonType: "string", minLength: 1, maxLength: 2000 },
      url: { bsonType: ["string", "null"], maxLength: 2000 },
      period: { bsonType: "string", pattern: "^\\d{4}-Q[1-4]$" },
      status: { enum: ["pending", "confirmed", "declined"] },
      decision: {
        bsonType: ["object", "null"],
        required: ["by", "byName", "at", "note"],
        additionalProperties: false,
        properties: {
          by: { bsonType: "objectId" },
          byName: { bsonType: "string", maxLength: 200 },
          at: { bsonType: "date" },
          note: { bsonType: "string", maxLength: 2000 },
        },
      },
      createdAt: { bsonType: "date" },
      updatedAt: { bsonType: "date" },
    },
  },
};
