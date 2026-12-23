/** Reading the evidence files attached to a goal, apart from the upload routes. */

import type { ObjectId } from "mongodb";
import { getDb } from "../../db/client.js";

/**
 * Per goal, not per period: a plan with 13 weekly windows and three artifacts
 * each still fits, while a runaway client can't turn a goal into unbounded
 * storage. Enforced on upload, counted from what's already stored.
 */
export const MAX_FILES_PER_GOAL = 60;

export const BUCKET_NAME = "goal_evidence";

export interface PublicEvidenceFile {
  id: string;
  name: string;
  contentType: string;
  size: number;
  periodKey: string | null;
  uploadedAt: string;
}

/** One person's files on a goal, newest first. The caller has checked access. */
export async function listEvidenceFiles(orgId: ObjectId, ownerId: ObjectId, goalId: string): Promise<PublicEvidenceFile[]> {
  const db = await getDb();
  const rows = await db
    .collection(`${BUCKET_NAME}.files`)
    .find({ "metadata.orgId": orgId, "metadata.userId": ownerId, "metadata.goalId": goalId })
    .sort({ uploadDate: -1 })
    .limit(MAX_FILES_PER_GOAL)
    .toArray();
  return rows.map((r) => ({
    id: (r._id as ObjectId).toHexString(),
    name: (r.metadata?.originalName as string) || (r.filename as string),
    contentType: (r.metadata?.contentType as string) || "application/octet-stream",
    size: r.length as number,
    periodKey: (r.metadata?.periodKey as string | null) ?? null,
    uploadedAt: (r.uploadDate as Date).toISOString(),
  }));
}
