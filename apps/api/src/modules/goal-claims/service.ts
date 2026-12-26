/**
 * Claims, as services: the website's routes and the MCP tools both call
 * these, so the rules, the audit row and the notices are the same.
 *
 * A claim never changes a number by itself. Only a manager's decision on
 * their own direct report does, and callers resolve that report first
 * (manager/resolve-report.ts, or team-access.ts for MCP).
 */

import { ObjectId, type Filter } from "mongodb";
import { claimPeriod, isAssignedGoalId } from "@espace-devhub/shared/goal-specs";
import { getGoalClaimsCollection, getGoalSpecsCollection, getGoalsCollection, getUsersCollection } from "../../db/collections.js";
import type { GoalClaim, User } from "../../db/types.js";
import { assignedSpecRecordFor, withAssignedTree } from "../../lib/assigned-goals.js";
import { auditBy, type AuditActor } from "../../lib/audit.js";
import { createNotification } from "../../lib/notifications.js";
import { HttpError } from "../../middleware/error-handler.js";
import { checkClaim, claimToJson, type ClaimInput, type ClaimJson } from "./claims.js";

const LIST_LIMIT = 300;
/** Open claims one person may have waiting, so a manager's queue can't be flooded. */
const MAX_OPEN = 50;

const gone = () => new HttpError(404, "not_found", "No claim with that id.");

/** Titles of someone's goals by id, shared goals included. */
async function goalTitles(orgId: ObjectId, userId: ObjectId): Promise<Map<string, string>> {
  const stored = await getGoalsCollection().then((c) => c.findOne({ orgId, userId }));
  const tree = await withAssignedTree(orgId, userId, stored);
  return new Map((tree?.l1s ?? []).flatMap((l1) => (l1.l2s ?? []).map((l2) => [l2.id, l2.title] as const)));
}

async function specOf(orgId: ObjectId, userId: ObjectId, goalId: string): Promise<Record<string, unknown> | null> {
  if (isAssignedGoalId(goalId)) return (await assignedSpecRecordFor(orgId, userId, goalId))?.spec ?? null;
  return (await getGoalSpecsCollection().then((c) => c.findOne({ orgId, userId, goalId })))?.spec ?? null;
}

export async function listMyClaims(orgId: ObjectId, userId: ObjectId, goalId?: string): Promise<ClaimJson[]> {
  const col = await getGoalClaimsCollection();
  const rows = await col.find({ orgId, userId, ...(goalId ? { goalId } : {}) }).sort({ createdAt: -1 }).limit(LIST_LIMIT).toArray();
  return rows.map(claimToJson);
}

export interface AddedClaim {
  claim: ClaimJson;
  goal: string;
  /** Who was asked to confirm it; null when no active manager is on file. */
  sentTo: string | null;
}

/** Save a claim and ask the manager. Saying the same thing again replaces the one still waiting. */
export async function addClaim(actor: AuditActor, input: ClaimInput): Promise<AddedClaim> {
  const { orgId, userId } = actor;
  const [titles, spec] = await Promise.all([goalTitles(orgId, userId), specOf(orgId, userId, input.goalId)]);
  const goal = titles.get(input.goalId);
  if (goal === undefined) throw new HttpError(404, "not_found", "No goal with that id.");
  const about = checkClaim(spec, input);

  const col = await getGoalClaimsCollection();
  const now = new Date();
  const period = claimPeriod(now);
  // Whose bug it was doesn't change with the quarter, so a defect is settled once.
  const same: Filter<GoalClaim> = {
    orgId, userId, goalId: input.goalId, kind: about.kind, subject: about.subject, ...(about.kind === "part" ? { period } : {}),
  };
  if (about.kind !== "explanation" && (await col.findOne({ ...same, status: "confirmed" }))) {
    throw new HttpError(409, "already_confirmed", "Your manager already confirmed this.");
  }
  let saved = about.kind === "explanation"
    ? null
    : await col.findOneAndUpdate(
        { ...same, status: "pending" },
        { $set: { text: about.text, url: about.url, subjectLabel: about.subjectLabel, updatedAt: now } },
        { returnDocument: "after" },
      );
  const isNew = saved === null;
  if (!saved) {
    if ((await col.countDocuments({ orgId, userId, status: "pending" })) >= MAX_OPEN) {
      throw new HttpError(409, "too_many_open", `You have ${MAX_OPEN} claims waiting. Let your manager answer some first.`);
    }
    saved = {
      _id: new ObjectId(), orgId, userId, goalId: input.goalId, ...about, period, status: "pending", decision: null, createdAt: now, updatedAt: now,
    };
    await col.insertOne(saved);
  }
  await auditBy(actor, {
    action: "goal_claim.add",
    targetType: "goal_claim",
    targetId: saved._id.toHexString(),
    after: { goalId: saved.goalId, kind: saved.kind, subject: saved.subject, replaced: !isNew },
  });

  const users = await getUsersCollection();
  const me = await users.findOne({ _id: userId, orgId }, { projection: { displayName: 1, managerId: 1 } });
  const manager = me?.managerId ? await users.findOne({ _id: me.managerId, orgId, status: "active" }, { projection: { displayName: 1 } }) : null;
  // Rewording one that already waits doesn't notify again.
  if (manager && isNew) {
    void createNotification({
      orgId,
      userId: manager._id,
      kind: "claim_submitted",
      title: `${me!.displayName || "A report"} asks you to confirm something`.slice(0, 200),
      body: `${saved.subjectLabel} on "${goal}": ${saved.text}`.slice(0, 2_000),
      data: { claimId: saved._id.toHexString(), goalId: saved.goalId, goalTitle: goal, subjectUserId: userId.toHexString(), subjectName: me!.displayName },
      createdBy: userId,
    });
  }
  return { claim: claimToJson(saved), goal, sentTo: manager?.displayName ?? null };
}

/** Take back a claim nobody confirmed. */
export async function withdrawClaim(actor: AuditActor, id: string): Promise<ClaimJson> {
  if (!/^[0-9a-f]{24}$/i.test(id)) throw gone();
  const col = await getGoalClaimsCollection();
  const mine = { _id: new ObjectId(id), orgId: actor.orgId, userId: actor.userId };
  const removed = await col.findOneAndDelete({ ...mine, status: { $ne: "confirmed" } });
  if (!removed) {
    if (await col.findOne(mine)) throw new HttpError(409, "already_confirmed", "Your manager confirmed this, so it stays.");
    throw gone();
  }
  await auditBy(actor, {
    action: "goal_claim.withdraw", targetType: "goal_claim", targetId: id,
    before: { goalId: removed.goalId, kind: removed.kind, subject: removed.subject, status: removed.status },
  });
  return claimToJson(removed);
}

export interface TeamClaim extends ClaimJson {
  user: { id: string; displayName: string };
  goal: { id: string; title: string };
}

/** Claims my active direct reports are waiting on, oldest first. */
export async function listTeamClaims(actor: Pick<AuditActor, "orgId" | "userId">): Promise<TeamClaim[]> {
  const { orgId } = actor;
  const reports = await getUsersCollection().then((c) =>
    c.find({ orgId, managerId: actor.userId, status: { $ne: "disabled" } }).toArray(),
  );
  if (reports.length === 0) return [];
  const rows = await getGoalClaimsCollection().then((c) =>
    c.find({ orgId, status: "pending", userId: { $in: reports.map((u) => u._id) } }).sort({ createdAt: 1 }).limit(LIST_LIMIT).toArray(),
  );
  const people = reports.filter((u) => rows.some((r) => r.userId.equals(u._id)));
  const titles = new Map(await Promise.all(people.map(async (u) => [u._id.toHexString(), await goalTitles(orgId, u._id)] as const)));
  return rows.flatMap((r) => {
    const uid = r.userId.toHexString();
    const title = titles.get(uid)?.get(r.goalId);
    if (title === undefined) return []; // the goal is gone from the tree
    const user = people.find((u) => u._id.equals(r.userId))!;
    return [{ ...claimToJson(r), user: { id: uid, displayName: user.displayName }, goal: { id: r.goalId, title } }];
  });
}

export interface ClaimDecision {
  decision: "confirm" | "decline";
  note: string;
}

/** Confirm or decline one report's claim, and tell them. `target` is already known to report to the actor. */
export async function decideClaim(
  actor: AuditActor, target: User, id: string, { decision, note }: ClaimDecision,
): Promise<{ claim: ClaimJson; goal: string }> {
  if (!/^[0-9a-f]{24}$/i.test(id)) throw gone();
  const said = note.trim().slice(0, 2_000);
  if (decision === "decline" && !said) throw new HttpError(400, "note_required", "Say why, so they know what to change.");
  const me = await getUsersCollection().then((c) => c.findOne({ _id: actor.userId, orgId: actor.orgId }, { projection: { displayName: 1 } }));
  const col = await getGoalClaimsCollection();
  const theirs = { _id: new ObjectId(id), orgId: actor.orgId, userId: target._id };
  const now = new Date();
  const byName = me?.displayName || "Your manager";
  const saved = await col.findOneAndUpdate(
    { ...theirs, status: "pending" },
    { $set: { status: decision === "confirm" ? "confirmed" : "declined", decision: { by: actor.userId, byName, at: now, note: said }, updatedAt: now } },
    { returnDocument: "after" },
  );
  if (!saved) {
    if (await col.findOne(theirs)) throw new HttpError(409, "not_pending", "This was already answered.");
    throw new HttpError(404, "not_found", "They took this back.");
  }
  await auditBy(actor, {
    action: "manager.goal_claim.decide",
    targetType: "goal_claim",
    targetId: id,
    before: { status: "pending" },
    after: { status: saved.status, subjectUserId: target._id.toHexString(), goalId: saved.goalId, kind: saved.kind, subject: saved.subject },
  });
  const goal = (await goalTitles(actor.orgId, target._id)).get(saved.goalId) ?? "a goal";
  void createNotification({
    orgId: actor.orgId,
    userId: target._id,
    kind: "claim_decided",
    title: decision === "confirm" ? "Your manager confirmed it" : "Your manager didn't confirm it",
    body: `${byName} ${decision === "confirm" ? "confirmed" : "didn't confirm"} "${saved.subjectLabel}" on "${goal}".${said ? ` ${said}` : ""}`.slice(0, 2_000),
    data: { goalId: saved.goalId, goalTitle: goal, claimId: id, decision },
    createdBy: actor.userId,
  });
  return { claim: claimToJson(saved), goal };
}
