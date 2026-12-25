/**
 * Goal-inputs controller — list / append / delete time-series entries.
 *
 * Append-only by convention: there is no PUT on an existing entry.
 * Update workflows are "delete + insert" so the audit trail stays
 * honest (who changed what, when).
 *
 * `value` is intentionally polymorphic. Different manual widgets
 * store different primitive shapes (Counter: number, Scale: 1-5,
 * Milestone: object map, Free-text: string). The Mongo validator
 * enforces presence + type-class; the widget interprets per-spec.
 */

import type { NextFunction, Request, Response } from "express";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { getGoalInputsCollection } from "../../db/collections.js";
import type {
  GoalInputEntry,
  GoalInputSource,
  GoalInputValue,
} from "../../db/types.js";
import { auditBy, networkMeta, writeAudit, type AuditActor } from "../../lib/audit.js";
import { HttpError } from "../../middleware/error-handler.js";
import { requireActiveAssignee } from "../../lib/assigned-goals.js";
import { isAssignedGoalId } from "@espace-devhub/shared/goal-specs";

// Polymorphic value. Each manual widget stores its own shape:
//   Counter / Scale → number, Free-text → string, Counter-bool → boolean,
//   Milestone → { periodKey, items: [{ id, label, done }] },
//   Before/After → { baseline, current }.
// The backend stays widget-agnostic — the widget interprets per-spec and
// the Mongo $jsonSchema validator already accepts object/array values —
// so we accept any JSON-serialisable value rather than enumerating each
// widget's shape (the prior flat-primitive union rejected Milestone's
// `items` array-of-objects with an `invalid_union` error). String length
// and collection breadth are capped so a runaway payload can't blow out a
// single document.
type JsonInput =
  | string
  | number
  | boolean
  | null
  | JsonInput[]
  | { [key: string]: JsonInput };

// Recursive JSON node — `null` is allowed at nested positions (e.g. an
// optional field inside a Milestone item) but NOT as a bare top-level
// value (the Mongo validator rejects a null `value`; absence is the
// document not existing).
const jsonNode: z.ZodType<JsonInput> = z.lazy(() =>
  z.union([
    z.string().max(8_000),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(jsonNode).max(500),
    z.record(z.string().min(1).max(200), jsonNode),
  ]),
);

const inputValue = z.union([
  z.string().max(8_000),
  z.number(),
  z.boolean(),
  z.array(jsonNode).max(500),
  z.record(z.string().min(1).max(200), jsonNode),
]);

const appendInputSchema = z.object({
  goalId: z.string().min(1).max(200),
  value: inputValue,
  note: z.string().max(2_000).nullable().optional(),
  /**
   * ISO timestamp the user is logging FOR (may be in the past for a
   * back-fill). Defaults to "now" when omitted.
   */
  ts: z.string().datetime({ offset: true }).optional(),
  source: z.enum(["manual", "auto"]).default("manual"),
});

const listQuerySchema = z.object({
  goalId: z.string().min(1).max(200).optional(),
  since: z.string().datetime({ offset: true }).optional(),
  until: z.string().datetime({ offset: true }).optional(),
  limit: z.coerce.number().int().min(1).max(2_000).default(500),
});

interface PublicEntry {
  id: string;
  goalId: string;
  ts: string;
  value: GoalInputValue;
  note: string | null;
  source: GoalInputSource;
  createdAt: string | null;
}

function toPublic(e: GoalInputEntry): PublicEntry {
  return {
    id: e._id.toHexString(),
    goalId: e.goalId,
    ts: e.ts.toISOString(),
    value: e.value,
    note: e.note,
    source: e.source,
    createdAt: e.createdAt ? e.createdAt.toISOString() : null,
  };
}

// ─── GET /api/v1/goal-inputs ─────────────────────────────────────────

export async function listGoalInputsHandler(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const session = req.session;
    if (!session) {
      throw new HttpError(401, "unauthenticated", "Login required.");
    }
    const { goalId, since, until, limit } = listQuerySchema.parse(req.query);

    const filter: Record<string, unknown> = {
      orgId: session.orgId,
      userId: session.userId,
    };
    if (goalId) filter.goalId = goalId;
    if (since || until) {
      const tsFilter: Record<string, Date> = {};
      if (since) tsFilter.$gte = new Date(since);
      if (until) tsFilter.$lte = new Date(until);
      filter.ts = tsFilter;
    }

    const col = await getGoalInputsCollection();
    // limit+1 probe: one extra row is how the response can say "there
    // was more" without a second count round-trip. Returned newest-first
    // (LIMIT must keep the newest entries); the client store re-sorts
    // ascending per goal on ingest.
    const probed = await col
      .find(filter)
      .sort({ ts: -1 })
      .limit(limit + 1)
      .toArray();
    const hasMore = probed.length > limit;
    const entries = hasMore ? probed.slice(0, limit) : probed;

    res.json({
      entries: entries.map(toPublic),
      // Audit #237: the cap used to be silent — a heavy history hit the
      // 2000-row ceiling and every consumer (compliance's first-entry
      // anchor above all) treated the truncated slice as complete.
      hasMore,
    });
  } catch (err) {
    next(err);
  }
}

// ─── POST /api/v1/goal-inputs ────────────────────────────────────────

export async function appendGoalInputHandler(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const session = req.session;
    if (!session) {
      throw new HttpError(401, "unauthenticated", "Login required.");
    }
    const payload = appendInputSchema.parse(req.body);
    // A shared goal only accepts entries from its current assignees.
    // Late writes are fine — the analytics grid marks them late.
    if (isAssignedGoalId(payload.goalId)) {
      await requireActiveAssignee(session.orgId, session.userId, payload.goalId);
    }
    const now = new Date();
    const ts = payload.ts ? new Date(payload.ts) : now;

    const doc = {
      orgId: session.orgId,
      userId: session.userId,
      goalId: payload.goalId,
      ts,
      value: payload.value as GoalInputValue,
      note: payload.note ?? null,
      source: payload.source,
      createdAt: now,
    } as Omit<GoalInputEntry, "_id">;

    const col = await getGoalInputsCollection();
    const result = await col.insertOne(doc as GoalInputEntry);

    await writeAudit({
      orgId: session.orgId,
      actorUserId: session.userId,
      actorRole: session.role,
      action: "goal_inputs.append",
      targetType: "goal_input",
      targetId: result.insertedId.toHexString(),
      after: { goalId: payload.goalId, source: payload.source },
      ...networkMeta(req),
    });

    res.status(201).json(
      toPublic({ ...(doc as GoalInputEntry), _id: result.insertedId }),
    );
  } catch (err) {
    next(err);
  }
}

// ─── DELETE /api/v1/goal-inputs/:entryId ─────────────────────────────

export async function deleteGoalInputHandler(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const session = req.session;
    if (!session) {
      throw new HttpError(401, "unauthenticated", "Login required.");
    }
    const entryId = req.params.entryId;
    if (typeof entryId !== "string" || !ObjectId.isValid(entryId)) {
      throw new HttpError(400, "validation_error", "Invalid entry id.");
    }
    const removed = await deleteGoalInput({ ...session, ...networkMeta(req) }, new ObjectId(entryId));
    res.json({ ok: true, deleted: removed ? 1 : 0 });
  } catch (err) {
    next(err);
  }
}

/**
 * Delete one of the person's own entries, on `goalId` when given; false when
 * there is none. Behind DELETE /goal-inputs/:entryId and the MCP
 * delete_entry tool.
 */
export async function deleteGoalInput(actor: AuditActor, _id: ObjectId, goalId?: string): Promise<boolean> {
  const col = await getGoalInputsCollection();
  const mine = { _id, orgId: actor.orgId, userId: actor.userId, ...(goalId ? { goalId } : {}) };
  // Entries on a shared goal can be superseded (edit = a newer entry) but
  // never deleted: the first save is the submission time the manager's
  // lateness analytics rely on.
  const existing = await col.findOne(mine, { projection: { goalId: 1 } });
  if (existing && isAssignedGoalId(existing.goalId)) {
    throw new HttpError(403, "assigned_goal_entry_locked", "Entries on a shared goal can be edited but not deleted.");
  }
  const result = await col.deleteOne(mine);
  if (result.deletedCount === 0) return false;
  await auditBy(actor, { action: "goal_inputs.delete", targetType: "goal_input", targetId: _id.toHexString() });
  return true;
}
