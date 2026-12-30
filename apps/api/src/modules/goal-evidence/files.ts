/** Reading the evidence files attached to a goal, apart from the upload routes. */

import { GridFSBucket, ObjectId, type Document } from "mongodb";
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

const publicFile = (r: Document): PublicEvidenceFile => ({
  id: (r._id as ObjectId).toHexString(),
  name: (r.metadata?.originalName as string) || (r.filename as string),
  contentType: (r.metadata?.contentType as string) || "application/octet-stream",
  size: r.length as number,
  periodKey: (r.metadata?.periodKey as string | null) ?? null,
  uploadedAt: (r.uploadDate as Date).toISOString(),
});

/** One person's files on a goal, newest first. The caller has checked access. */
export async function listEvidenceFiles(orgId: ObjectId, ownerId: ObjectId, goalId: string): Promise<PublicEvidenceFile[]> {
  const db = await getDb();
  const rows = await db
    .collection(`${BUCKET_NAME}.files`)
    .find({ "metadata.orgId": orgId, "metadata.userId": ownerId, "metadata.goalId": goalId })
    .sort({ uploadDate: -1 })
    .limit(MAX_FILES_PER_GOAL)
    .toArray();
  return rows.map(publicFile);
}

/** One of a person's files with its bytes, or null when they have no such file. The caller has checked access. */
export async function readEvidenceFile(
  orgId: ObjectId,
  ownerId: ObjectId,
  fileId: string,
): Promise<{ file: PublicEvidenceFile & { goalId: string }; bytes: Buffer } | null> {
  if (!/^[0-9a-f]{24}$/i.test(fileId)) return null;
  const _id = new ObjectId(fileId);
  const db = await getDb();
  const row = await db
    .collection(`${BUCKET_NAME}.files`)
    .findOne({ _id, "metadata.orgId": orgId, "metadata.userId": ownerId });
  if (!row) return null;
  const chunks: Buffer[] = [];
  for await (const chunk of new GridFSBucket(db, { bucketName: BUCKET_NAME }).openDownloadStream(_id)) chunks.push(chunk as Buffer);
  return { file: { ...publicFile(row), goalId: String(row.metadata?.goalId ?? "") }, bytes: Buffer.concat(chunks) };
}
