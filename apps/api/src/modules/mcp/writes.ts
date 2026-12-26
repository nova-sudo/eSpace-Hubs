/**
 * The writes behind the MCP write tools, as one swappable object like
 * `McpData`. Each one lands in the same collection, with the same rules,
 * as the web app's own route, so the dashboard shows it at once — and
 * writes the same domain audit row with `via: "mcp"` beside the
 * `mcp.tool_call` row the server adds.
 */

import {
  isAssignedGoalId,
  uniqueGoalIds,
} from "@espace-devhub/shared/goal-specs";
import {
  getEvidenceCollection,
  getGoalContextCollection,
  getGoalInputsCollection,
  getGoalSpecsCollection,
  getGoalsCollection,
  getGuidedProgressCollection,
} from "../../db/collections.js";
import type { StoredPlan } from "../completion-plan/plan.js";
import { mongoPlanStore } from "../completion-plan/store.js";
import { archiveGoalTree } from "../goals/archive.js";
import { acknowledgeMyVerdict } from "../goal-verdicts/controller.js";
import { unstarEvidence } from "../evidence/controller.js";
import { republishLink, runPublish, toPublic, unlinkIssue } from "../github-links/controller.js";
import { storeEvidenceFile } from "../goal-evidence/controller.js";
import type { PublicEvidenceFile } from "../goal-evidence/files.js";
import { deleteGoalInput } from "../goal-inputs/controller.js";
import { updateNotificationPrefs } from "../notifications/controller.js";
import { patchSnapshot } from "../snapshots/controller.js";
import { getNotificationsCollection } from "../../db/collections.js";
import { ObjectId } from "mongodb";
import {
  DEFAULT_ENGAGEMENT,
  GOALS_SCHEMA_VERSION,
  type EvidenceKind,
  type GoalInputEntry,
  type GoalInputValue,
  type GoalL1,
} from "../../db/types.js";
import { writeAudit, type AuditActor } from "../../lib/audit.js";
import type { ResolvedNotificationPrefs } from "../../lib/notifications.js";
import {
  requireActiveAssignee,
  stripAssigned,
} from "../../lib/assigned-goals.js";
import { primaryRole } from "../../lib/user-roles.js";
import { HttpError } from "../../middleware/error-handler.js";
import { goalsUpsertSchema } from "../goals/schemas.js";
import type { ClaimInput, ClaimJson } from "../goal-claims/claims.js";
import { addClaim, withdrawClaim, type AddedClaim } from "../goal-claims/service.js";
import { saveGoalSpec } from "../goal-specs/save-spec.js";
import { testConnection } from "../integrations/proxy.js";
import type { ToolId } from "./process-model.js";
import type { McpPrincipal } from "./tokens.js";

export interface TreeEditResult<T> {
  l1s: GoalL1[];
  result: T;
  audit: { action: string; targetId: string; before: unknown; after: unknown };
}

export interface ReadingInput {
  goalId: string;
  value: GoalInputValue;
  note: string | null;
  ts: Date;
}

export interface EvidenceInput {
  id: string;
  kind: EvidenceKind;
  ref: string;
  title: string;
  date: string;
  impact: string;
}

export interface SavedTracker {
  spec: Record<string, unknown>;
  /** A tracker was already stored for this goal and was replaced. */
  replaced: boolean;
  /** The approval block as stored (null for trackers that need none). */
  approval: Record<string, unknown> | null;
  /** Who was asked to approve it by this save, if anyone. */
  sentTo: { scope: "manager" | "admins"; name: string | null } | null;
}

export interface McpWrites {
  /** Read-modify-write the own tree under the optimistic-concurrency guard. */
  editTree<T>(p: McpPrincipal, edit: (l1s: GoalL1[]) => TreeEditResult<T>): Promise<T>;
  appendReading(p: McpPrincipal, input: ReadingInput): Promise<{ id: string }>;
  upsertEvidence(p: McpPrincipal, input: EvidenceInput): Promise<{ created: boolean }>;
  putContext(p: McpPrincipal, goalId: string, answers: Record<string, unknown>): Promise<void>;
  /**
   * Replace the whole own tree, archiving the outgoing one under
   * `archiveLabel` first when it has anything in it (Past cycles).
   */
  replaceTree(
    p: McpPrincipal,
    l1s: GoalL1[],
    archiveLabel: string | null,
  ): Promise<{ archived: boolean; replacedObjectives: number }>;
  /** Delete a goal's tracker (the goal and its entries stay). */
  removeTracker(p: McpPrincipal, goalId: string): Promise<{ deleted: boolean }>;
  /** Acknowledge or dispute my current manager grade on a goal. */
  acknowledgeGrade?(p: McpPrincipal, goalId: string, input: { disagree: boolean; note: string }): Promise<unknown>;
  /** Mark some (ids) or all notifications read; returns how many changed. */
  markNotificationsRead?(p: McpPrincipal, ids: string[] | null): Promise<number>;
  /** Publish plan periods (0-based indexes, or all due) as GitHub issues. */
  publishToGithub?(
    p: McpPrincipal,
    goalId: string,
    repo: string,
    periodIndexes: number[] | undefined,
  ): Promise<{ created: number; adopted: number; skipped: number; remaining: number; links: unknown[] }>;
  /** Delete one of my entries on a goal; false when there is none. */
  deleteEntry?(p: McpPrincipal, goalId: string, entryId: string): Promise<boolean>;
  /** Take an item off my starred evidence, and return it. */
  unstarEvidence?(p: McpPrincipal, id: string): Promise<{ id: string; ref: string; title: string }>;
  /** Write a saved week's note from the one it has. */
  noteSnapshot?(p: McpPrincipal, week: string, note: (current: string) => string): Promise<{ week: string; note: string }>;
  /** Change what I am notified about. */
  setNotificationPrefs?(p: McpPrincipal, change: Parameters<typeof updateNotificationPrefs>[2]): Promise<ResolvedNotificationPrefs>;
  /** Stop following a period's GitHub issue. The issue itself stays. */
  unlinkIssue?(p: McpPrincipal, linkId: string): Promise<IssueLink>;
  /** Open a new GitHub issue for a period in place of the one it has. */
  republishIssue?(p: McpPrincipal, linkId: string): Promise<IssueLink>;
  /** Keep a file with a goal's period. */
  attachFile?(p: McpPrincipal, input: Parameters<typeof storeEvidenceFile>[1]): Promise<PublicEvidenceFile>;
  /** Say which goals starred work supports, or what it achieved. Returns the ids that exist. */
  linkEvidence?(p: McpPrincipal, items: Array<{ id: string; goalIds?: string[]; impact?: string }>): Promise<string[]>;
  /** Remember a choice in a guided process. */
  saveGuided?(p: McpPrincipal, change: { tools?: string[]; skip?: string }): Promise<void>;
  /** Store the completion plan `change` makes of the current one. Runs it again when the plan moved on meanwhile. */
  changePlan?(p: McpPrincipal, change: (plan: StoredPlan | undefined) => StoredPlan): Promise<StoredPlan>;
  /** Tick or untick one completion plan action; false when it isn't in the plan. */
  tickPlanAction?(p: McpPrincipal, actionId: string, doneAt: Date | null): Promise<boolean>;
  /** Try a provider with the stored credentials; the outcome lands on the integration. */
  testIntegration?(p: McpPrincipal, providerId: ToolId): Promise<void>;
  /** Save a tracker through the website's own save path (goal-specs/save-spec). */
  saveTracker(p: McpPrincipal, goalId: string, spec: Record<string, unknown>): Promise<SavedTracker>;
  /** Save an edited tracker of the same kind: the website's Edit setup. Its approval and history stay. */
  updateTracker?(p: McpPrincipal, goalId: string, spec: Record<string, unknown>): Promise<void>;
  /** Ask my manager to confirm something about an automatic goal. */
  addClaim?(p: McpPrincipal, input: ClaimInput): Promise<AddedClaim>;
  withdrawClaim?(p: McpPrincipal, id: string): Promise<ClaimJson>;
}

export type IssueLink = ReturnType<typeof toPublic>;

const actorOf = (p: McpPrincipal): AuditActor => ({
  orgId: p.orgId, userId: p.userId, role: primaryRole(p.user), auditExtra: { via: "mcp" },
});

const scopeOf = (p: McpPrincipal) => ({ orgId: p.orgId, userId: p.userId });

function audit(p: McpPrincipal, action: string, targetType: string, targetId: string, before: unknown, after: unknown) {
  return writeAudit({
    orgId: p.orgId,
    actorUserId: p.userId,
    actorRole: primaryRole(p.user),
    action,
    targetType,
    targetId,
    before,
    after: { ...(after as object), via: "mcp" },
  });
}

/** Tries before giving up when another device keeps saving the tree. */
const TREE_RETRIES = 3;

export const mongoMcpWrites: McpWrites = {
  async editTree(p, edit) {
    const goals = await getGoalsCollection();
    for (let attempt = 0; attempt < TREE_RETRIES; attempt++) {
      const current = await goals.findOne(scopeOf(p));
      const base = current ? uniqueGoalIds(stripAssigned(current.l1s)) : [];
      const out = edit(base);
      // Same route-layer validation the Goals page's PUT applies.
      const parsed = goalsUpsertSchema.parse({ l1s: out.l1s });
      const now = new Date();
      try {
        const written = current
          ? await goals.findOneAndUpdate(
              { ...scopeOf(p), updatedAt: current.updatedAt },
              { $set: { l1s: parsed.l1s, schemaVersion: GOALS_SCHEMA_VERSION, updatedAt: now } },
              { returnDocument: "after" },
            )
          : (await goals.insertOne({
              ...scopeOf(p),
              l1s: parsed.l1s,
              schemaVersion: GOALS_SCHEMA_VERSION,
              cycleId: null,
              updatedAt: now,
            } as unknown as Parameters<typeof goals.insertOne>[0]),
            true);
        if (!written) continue; // tree moved underneath us — reread and reapply
      } catch (err) {
        if ((err as { code?: number })?.code === 11000) continue; // raced a first save
        throw err;
      }
      await audit(p, out.audit.action, "goal", out.audit.targetId, out.audit.before, out.audit.after);
      return out.result;
    }
    throw new HttpError(
      409,
      "goals_conflict",
      "Your goals kept changing on another device. Try again in a moment.",
    );
  },

  async appendReading(p, input) {
    if (isAssignedGoalId(input.goalId)) {
      await requireActiveAssignee(p.orgId, p.userId, input.goalId);
    }
    const doc = {
      ...scopeOf(p),
      goalId: input.goalId,
      ts: input.ts,
      value: input.value,
      note: input.note,
      source: "mcp",
      createdAt: new Date(),
    } as Omit<GoalInputEntry, "_id">;
    const res = await getGoalInputsCollection().then((c) => c.insertOne(doc as GoalInputEntry));
    await audit(p, "goal_inputs.append", "goal_input", res.insertedId.toHexString(), null, {
      goalId: input.goalId,
      source: "mcp",
    });
    return { id: res.insertedId.toHexString() };
  },

  async upsertEvidence(p, input) {
    const col = await getEvidenceCollection();
    const res = await col.findOneAndUpdate(
      { ...scopeOf(p), id: input.id },
      {
        $set: {
          kind: input.kind,
          ref: input.ref,
          title: input.title,
          date: input.date,
          ...(input.impact ? { impact: input.impact } : {}),
        },
        // impact can sit in only one of the two operators, or Mongo refuses the update.
        $setOnInsert: { ...scopeOf(p), id: input.id, ...(input.impact ? {} : { impact: "" }), starredAt: new Date() },
      },
      { upsert: true, returnDocument: "before" },
    );
    await audit(p, "evidence.star", "evidence", input.id, null, { kind: input.kind });
    return { created: res === null };
  },

  async deleteEntry(p, goalId, entryId) {
    return ObjectId.isValid(entryId) && deleteGoalInput(actorOf(p), new ObjectId(entryId), goalId);
  },

  unstarEvidence(p, id) {
    return unstarEvidence(actorOf(p), id);
  },

  async noteSnapshot(p, week, note) {
    const saved = await patchSnapshot(actorOf(p), week, (current) => ({ note: note(current.note ?? "") }));
    return { week: saved.week, note: saved.note };
  },

  setNotificationPrefs(p, change) {
    return updateNotificationPrefs(p.orgId, p.userId, change);
  },

  async unlinkIssue(p, linkId) {
    return toPublic(await unlinkIssue(actorOf(p), linkId));
  },

  async republishIssue(p, linkId) {
    return toPublic(await republishLink(actorOf(p), linkId));
  },

  attachFile(p, input) {
    return storeEvidenceFile(actorOf(p), input);
  },

  async linkEvidence(p, items) {
    const col = await getEvidenceCollection();
    const saved: string[] = [];
    for (const { id, goalIds, impact } of items) {
      const $set = { ...(goalIds ? { goalIds } : {}), ...(impact !== undefined ? { impact } : {}) };
      const res = await col.updateOne({ ...scopeOf(p), id }, { $set });
      if (res.matchedCount === 0) continue;
      saved.push(id);
      await audit(p, "evidence.link", "evidence", id, null, { goalIds: goalIds ?? null, impact: impact !== undefined });
    }
    return saved;
  },

  async saveGuided(p, { tools, skip }) {
    const now = new Date();
    await getGuidedProgressCollection().then((c) =>
      c.updateOne(
        scopeOf(p),
        {
          $set: {
            ...(tools ? { tools } : {}),
            ...(skip ? { [`skipped.${skip}`]: now } : {}),
            updatedAt: now,
          },
          $setOnInsert: scopeOf(p),
        },
        { upsert: true },
      ),
    );
  },

  async changePlan(p, change) {
    const size = (plan: StoredPlan) => ({
      status: plan.status,
      goals: plan.goals.length,
      actions: plan.goals.reduce((n, g) => n + g.actions.length, 0),
    });
    for (let attempt = 0; attempt < TREE_RETRIES; attempt++) {
      const stored = (await getGuidedProgressCollection().then((c) => c.findOne(scopeOf(p))))?.plan;
      const next = change(stored);
      if (!(await mongoPlanStore.replace(p, next, stored))) continue;
      await audit(p, "completion_plan.save", "completion_plan", p.userId.toHexString(), stored ? size(stored) : null, size(next));
      return next;
    }
    throw new HttpError(409, "plan_changed", "Your plan kept changing somewhere else. Try again in a moment.");
  },

  async tickPlanAction(p, actionId, doneAt) {
    return (await mongoPlanStore.tick(p, actionId, doneAt)) !== null;
  },

  testIntegration(p, providerId) {
    return testConnection({ ...scopeOf(p), engagement: p.user.engagement ?? DEFAULT_ENGAGEMENT }, providerId);
  },

  async putContext(p, goalId, answers) {
    const $set: Record<string, unknown> = { updatedAt: new Date() };
    const $unset: Record<string, ""> = {};
    for (const [k, v] of Object.entries(answers)) {
      if (v === null) $unset[`answers.${k}`] = "";
      else $set[`answers.${k}`] = v;
    }
    await getGoalContextCollection().then((c) =>
      c.updateOne(
        { ...scopeOf(p), goalId },
        {
          $set,
          ...(Object.keys($unset).length ? { $unset } : {}),
          $setOnInsert: { ...scopeOf(p), goalId },
        },
        { upsert: true },
      ),
    );
    await audit(p, "goal_context.upsert", "goal_context", goalId, null, { keys: Object.keys(answers) });
  },

  async updateTracker(p, goalId, spec) {
    await saveGoalSpec({ ...scopeOf(p), role: primaryRole(p.user) }, goalId, spec, { auditExtra: { via: "mcp" } });
  },

  addClaim(p, input) {
    return addClaim(actorOf(p), input);
  },

  withdrawClaim(p, id) {
    return withdrawClaim(actorOf(p), id);
  },

  async saveTracker(p, goalId, spec) {
    // A build-your-own tracker always goes (back) to the approver, as the
    // website's "Build my own" does; the stored decision is server-owned,
    // so this can only submit, never approve.
    const candidate: Record<string, unknown> = { ...spec };
    delete candidate.approval;
    if (candidate.widget === "COMPOSED") {
      candidate.approval = { status: "pending", submittedAt: Date.now() };
    }
    const saved = await saveGoalSpec(
      { orgId: p.orgId, userId: p.userId, role: primaryRole(p.user) },
      goalId,
      candidate,
      { submit: true, auditExtra: { via: "mcp" } },
    );
    const approval = (saved.spec.approval as Record<string, unknown> | undefined) ?? null;
    return {
      spec: saved.spec as unknown as Record<string, unknown>,
      replaced: saved.replaced,
      approval,
      sentTo: saved.routed
        ? {
            scope: saved.routed.routedToManager ? "manager" : "admins",
            name: saved.routed.managerName,
          }
        : null,
    };
  },

  async replaceTree(p, l1s, archiveLabel) {
    const goals = await getGoalsCollection();
    const parsed = goalsUpsertSchema.parse({ l1s });
    for (let attempt = 0; attempt < TREE_RETRIES; attempt++) {
      const current = await goals.findOne(scopeOf(p));
      const outgoing = current ? stripAssigned(current.l1s) : [];
      const now = new Date();
      let written;
      try {
        written = current
          ? await goals.findOneAndUpdate(
              { ...scopeOf(p), updatedAt: current.updatedAt },
              { $set: { l1s: parsed.l1s, schemaVersion: GOALS_SCHEMA_VERSION, updatedAt: now } },
              { returnDocument: "after" },
            )
          : (await goals.insertOne({
              ...scopeOf(p),
              l1s: parsed.l1s,
              schemaVersion: GOALS_SCHEMA_VERSION,
              cycleId: null,
              updatedAt: now,
            } as unknown as Parameters<typeof goals.insertOne>[0]),
            true);
      } catch (err) {
        if ((err as { code?: number })?.code === 11000) continue;
        throw err;
      }
      if (!written) continue;
      const archived =
        archiveLabel && outgoing.length > 0
          ? await archiveGoalTree(
              { orgId: p.orgId, userId: p.userId, role: primaryRole(p.user) },
              outgoing,
              archiveLabel,
              now,
              { via: "mcp" },
            )
          : false;
      await audit(p, "goals.upsert", "goals", "import", { l1Count: outgoing.length }, {
        op: "import",
        l1Count: parsed.l1s.length,
        archived,
      });
      return { archived, replacedObjectives: outgoing.length };
    }
    throw new HttpError(
      409,
      "goals_conflict",
      "Your goals kept changing on another device. Try again in a moment.",
    );
  },

  async removeTracker(p, goalId) {
    const res = await getGoalSpecsCollection().then((c) => c.deleteOne({ ...scopeOf(p), goalId }));
    if (res.deletedCount > 0) await audit(p, "goal_specs.delete", "goal_spec", goalId, null, {});
    return { deleted: res.deletedCount > 0 };
  },

  async acknowledgeGrade(p, goalId, input) {
    return acknowledgeMyVerdict(
      { orgId: p.orgId, userId: p.userId, role: primaryRole(p.user) },
      goalId,
      { ...input, eventId: null },
    );
  },

  async markNotificationsRead(p, ids) {
    const col = await getNotificationsCollection();
    const filter: Record<string, unknown> = { ...scopeOf(p), readAt: null };
    if (ids) filter._id = { $in: ids.filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id)) };
    const res = await col.updateMany(filter, { $set: { readAt: new Date() } });
    return res.modifiedCount;
  },

  async publishToGithub(p, goalId, repo, periodIndexes) {
    const out = await runPublish(
      { ip: null, ua: null },
      { orgId: p.orgId, userId: p.userId, role: primaryRole(p.user) },
      goalId,
      repo,
      periodIndexes,
    );
    return {
      created: out.created,
      adopted: out.adopted,
      skipped: out.skipped,
      remaining: out.remaining,
      links: out.links.map(toPublic),
    };
  },
};
