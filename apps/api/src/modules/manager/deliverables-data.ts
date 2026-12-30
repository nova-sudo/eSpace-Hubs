/** The reads behind a report's deliverables. The caller has checked that `target` is their report. */

import { SPEC_VARIANTS, isAssignedGoalId, parseAssignedGoalId } from "@espace-devhub/shared/goal-specs";
import { ObjectId } from "mongodb";
import {
  getAssignedGoalsCollection,
  getGoalInputsCollection,
  getGoalSpecsCollection,
  getGoalsCollection,
} from "../../db/collections.js";
import type { GoalSpecRecord, User } from "../../db/types.js";
import { assignedSpecRecordFor, withAssignedTree } from "../../lib/assigned-goals.js";
import { HttpError } from "../../middleware/error-handler.js";
import { listEvidenceFiles } from "../goal-evidence/files.js";
import { deliverablesOf, type Deliverables, type SavedEntry } from "./deliverables.js";
import { scorecardPartIds, specVariant, trackerStartedAt } from "./goal-health.js";

/** The same cap as every other full read of one goal's entries. */
const MAX_ENTRIES = 2000;

/** The day a shared goal was assigned. */
async function assignedAt(orgId: ObjectId, goalId: string): Promise<Date | null> {
  const hex = parseAssignedGoalId(goalId);
  if (!hex) return null;
  const doc = await getAssignedGoalsCollection().then((c) => c.findOne({ _id: new ObjectId(hex), orgId }, { projection: { createdAt: 1 } }));
  return doc?.createdAt ?? null;
}

export interface GoalDeliverables extends Deliverables {
  goal: { id: string; code: string; title: string; objective: string };
}

export async function computeDeliverables(
  orgId: ObjectId,
  target: User,
  goalId: string,
  now = Date.now(),
): Promise<GoalDeliverables> {
  const scope = { orgId, userId: target._id };
  const [tree, record, files] = await Promise.all([
    getGoalsCollection().then((c) => c.findOne(scope)).then((t) => withAssignedTree(orgId, target._id, t)),
    isAssignedGoalId(goalId)
      ? assignedSpecRecordFor(orgId, target._id, goalId)
      : getGoalSpecsCollection().then((c) => c.findOne({ ...scope, goalId })),
    listEvidenceFiles(orgId, target._id, goalId),
  ]);
  const l1 = (tree?.l1s ?? []).find((g) => (g.l2s ?? []).some((x) => x.id === goalId));
  const l2 = l1?.l2s.find((x) => x.id === goalId);
  if (!l1 || !l2) throw new HttpError(404, "not_found", "No such goal for this report.");

  const spec = (record?.spec ?? null) as Record<string, unknown> | null;
  const rows = await getGoalInputsCollection().then((c) =>
    c
      .find({ ...scope, goalId: { $in: [goalId, ...scorecardPartIds(spec, goalId)] } })
      .sort({ ts: -1, _id: -1 })
      .limit(MAX_ENTRIES)
      .toArray(),
  );
  const entries = rows.map((r): SavedEntry => ({
    id: r._id.toHexString(),
    ts: new Date(r.ts).getTime(),
    value: r.value,
    note: r.note ?? null,
    source: r.source,
    goalId: r.goalId,
    savedAt: r.createdAt ? new Date(r.createdAt).getTime() : null,
  }));
  const auto = specVariant(spec) === SPEC_VARIANTS.AUTO && spec?.kind !== SPEC_VARIANTS.HYBRID;
  // Periods before the tracker, or before they were hired, are nobody's to fill.
  const firstRow = rows.reduce<Date | null>((min, r) => {
    const at = r._id.getTimestamp();
    return min && min <= at ? min : at;
  }, null);
  const created = isAssignedGoalId(goalId)
    ? await assignedAt(orgId, goalId)
    : ((record as GoalSpecRecord | null)?._id.getTimestamp() ?? null);
  const stamped = spec && {
    ...spec,
    ...(created ? { createdAt: trackerStartedAt(created, firstRow, spec).toISOString() } : {}),
    hireDate: target.hireDate?.toISOString(),
  };
  return {
    goal: { id: l2.id, code: l2.code, title: l2.title, objective: l1.title },
    ...deliverablesOf({ spec: stamped, entries, files, now, owed: !auto }),
  };
}
