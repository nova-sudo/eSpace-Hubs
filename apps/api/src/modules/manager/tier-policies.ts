/**
 * Tier policies as services: the achievement-level CRITERIA a manager sets
 * for a Goal Code. The website's routes (./controller.ts) and the assistant's
 * tools (modules/mcp/manager-policy-tools.ts) both call these, so the rules,
 * the audit row and the notice to everyone graded by it are the same.
 *
 * Distinct from a goal verdict, which grades ONE report's ONE goal. A policy
 * applies org-wide to every goal with that code, not only to this manager's
 * reports. An L2-code policy wins over its parent L1-code policy, per field
 * (modules/tier-policies/controller.ts). `finalTiers` (whole goal) and
 * `cadenceTiers` (per window) are set and read independently.
 */

import { ObjectId } from "mongodb";
import { assignedGoalId } from "@espace-devhub/shared/goal-specs";
import { getAssignedGoalsCollection, getGoalsCollection } from "../../db/collections.js";
import type { GoalTierPolicy, TierCriteria } from "../../db/types.js";
import { auditBy, type AuditActor } from "../../lib/audit.js";
import {
  currentCycleKey,
  deleteTierPolicy,
  listTierPolicies,
  upsertTierPolicy,
} from "../../lib/goal-tier-policies.js";
import { createNotification } from "../../lib/notifications.js";
import { HttpError } from "../../middleware/error-handler.js";
import {
  findGovernedGoal,
  tierPolicyNotificationData,
  type GovernedGoal,
  type TierPolicyChange,
} from "./tier-policy-notify.js";

export interface PolicyJson {
  code: string;
  cycleKey: string | null;
  finalTiers: TierCriteria | null;
  cadenceTiers: TierCriteria | null;
  updatedAt: string;
}

const policyToJson = (p: GoalTierPolicy): PolicyJson => ({
  code: p.code,
  cycleKey: p.cycleKey ?? null,
  finalTiers: p.finalTiers,
  cadenceTiers: p.cadenceTiers,
  updatedAt: p.updatedAt.toISOString(),
});

export async function listPolicies(orgId: ObjectId): Promise<PolicyJson[]> {
  return (await listTierPolicies(orgId)).map(policyToJson);
}

export interface GoalCodeRow {
  code: string;
  level: "L1" | "L2";
  title: string;
  goals: number;
  people: number;
}

/**
 * F6 — the codes that actually exist, with their blast radius. Powers
 * the authoring picker AND the "affects N goals across M people"
 * preview, replacing the free-text input where a typo governed nobody,
 * silently. Scans every goal tree in the org — bounded (tens of users,
 * hundreds of goals) and manager-gated.
 */
export async function listGoalCodes(orgId: ObjectId): Promise<GoalCodeRow[]> {
  const goals = await getGoalsCollection();
  const byCode = new Map<
    string,
    { code: string; level: "L1" | "L2"; title: string; goals: number; people: Set<string> }
  >();
  const tally = (
    code: string,
    level: "L1" | "L2",
    title: string,
    userId: string,
  ) => {
    const key = code.trim();
    if (!key) return;
    let row = byCode.get(key);
    if (!row) {
      row = { code: key, level, title, goals: 0, people: new Set() };
      byCode.set(key, row);
    }
    row.goals += 1;
    row.people.add(userId);
  };
  for await (const tree of goals.find({ orgId: orgId })) {
    const uid = String(tree.userId);
    for (const l1 of tree.l1s || []) {
      tally(l1.code || "", "L1", l1.title || "", uid);
      for (const l2 of l1.l2s || []) {
        tally(l2.code || "", "L2", l2.title || "", uid);
      }
    }
  }
  // Shared goals: one L2 per assignee, carrying the goal's code.
  const assigned = await getAssignedGoalsCollection();
  for await (const g of assigned.find({ orgId: orgId, status: "active" })) {
    for (const uid of g.assigneeIds) tally(g.code || "", "L2", g.title || "", String(uid));
  }
  return [...byCode.values()]
    .sort((a, b) => a.code.localeCompare(b.code))
    .map((r) => ({ ...r, people: r.people.size }));
}

/** Validates a { notAchieved, achieved, overAchieved, roleModel } shape,
 *  each an optional string|null capped at 600 chars. Returns null for an
 *  explicit `null` input (clears the policy field); throws on anything else
 *  malformed. Undefined input means "leave this field untouched". */
function parseTierCriteria(
  raw: unknown,
  fieldName: string,
): TierCriteria | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  if (typeof raw !== "object" || Array.isArray(raw)) {
    throw new HttpError(400, "invalid_tiers", `${fieldName} must be an object or null.`);
  }
  const obj = raw as Record<string, unknown>;
  const out: TierCriteria = {
    notAchieved: null,
    achieved: null,
    overAchieved: null,
    roleModel: null,
  };
  for (const key of ["notAchieved", "achieved", "overAchieved", "roleModel"] as const) {
    const v = obj[key];
    if (v === undefined || v === null) continue;
    if (typeof v !== "string") {
      throw new HttpError(400, "invalid_tiers", `${fieldName}.${key} must be a string or null.`);
    }
    out[key] = v.slice(0, 600);
  }
  return out;
}

/** The stored policy row for (code, cycle) — the audit's `before`. */
async function findTierPolicyRow(
  orgId: ObjectId,
  code: string,
  cycleKey: string | null,
) {
  const rows = await listTierPolicies(orgId);
  return (
    rows.find((p) => p.code === code && (p.cycleKey ?? null) === cycleKey) ??
    null
  );
}

/** Audit projection of a policy row — the criteria text itself. */
function tierPolicyAuditState(
  row: { cycleKey?: string | null; finalTiers: TierCriteria | null; cadenceTiers: TierCriteria | null } | null,
) {
  if (!row) return null;
  return {
    cycleKey: row.cycleKey ?? "legacy",
    finalTiers: row.finalTiers ?? null,
    cadenceTiers: row.cadenceTiers ?? null,
  };
}

/** Set (or clear) the final and/or cadence tier criteria for a Goal Code. */
export async function setPolicy(
  actor: AuditActor,
  rawCode: string,
  body: { finalTiers?: unknown; cadenceTiers?: unknown; cycleKey?: unknown },
): Promise<PolicyJson> {
  const code = rawCode.trim();
  if (!code) {
    throw new HttpError(400, "invalid_code", "A Goal Code is required.");
  }
  const finalTiers = parseTierCriteria(body.finalTiers, "finalTiers");
  const cadenceTiers = parseTierCriteria(body.cadenceTiers, "cadenceTiers");
  if (finalTiers === undefined && cadenceTiers === undefined) {
    throw new HttpError(400, "nothing_to_set", "Provide finalTiers and/or cadenceTiers.");
  }
  // F6 — every new write is cycle-scoped. Omitted → the current year;
  // an explicit key must look like one so a typo can't mint a policy
  // no cycle will ever resolve.
  const cycleKey =
    body.cycleKey === undefined || body.cycleKey === null ? currentCycleKey() : String(body.cycleKey).trim();
  if (!/^\d{4}$/.test(cycleKey)) {
    throw new HttpError(400, "invalid_cycle", 'cycleKey must be "YYYY".');
  }

  const beforeRow = await findTierPolicyRow(actor.orgId, code, cycleKey);
  const updated = await upsertTierPolicy({ orgId: actor.orgId, code, cycleKey, finalTiers, cadenceTiers, setBy: actor.userId });

  // Org-wide grading criteria, last-write-wins across managers —
  // exactly the kind of write the audit page must be able to answer
  // "who changed this and when, from what to what" for.
  await auditBy(actor, {
    action: "manager.tier_policy.set",
    targetType: "tier_policy",
    targetId: updated.code,
    before: tierPolicyAuditState(beforeRow),
    after: tierPolicyAuditState(updated),
  });

  // F6 — the governed must hear about it: changed criteria discovered
  // at grading time is the exact trust failure this feature exists to
  // close. Best-effort and after the response-critical work.
  void notifyGovernedEngineers(actor.orgId, actor.userId, code, cycleKey);
  return policyToJson(updated);
}

/**
 * Remove one policy row — matching goals fall back to their own tiers. A
 * null `cycleKey` is the unscoped pre-F6 row; removing one never touches
 * the other. False when there was none.
 */
export async function removePolicy(actor: AuditActor, rawCode: string, cycleKey: string | null): Promise<boolean> {
  const code = rawCode.trim();
  const beforeRow = await findTierPolicyRow(actor.orgId, code, cycleKey);
  const deleted = await deleteTierPolicy(actor.orgId, code, cycleKey);
  if (deleted) {
    await auditBy(actor, {
      action: "manager.tier_policy.delete",
      targetType: "tier_policy",
      targetId: code,
      before: tierPolicyAuditState(beforeRow),
      after: { cycleKey: cycleKey ?? "legacy", deleted: true },
    });
    // The governed goals just lost their manager ladder — same trust
    // rule as setting one: they hear about it now, not at grading time.
    void notifyGovernedEngineers(actor.orgId, actor.userId, code, cycleKey, "deleted");
  }
  return deleted;
}

/**
 * Notify every engineer whose tree carries `code` that its grading
 * criteria changed. Fire-and-forget from the policy PUT / DELETE — a
 * notify failure must never fail the save.
 *
 * Each row carries `goalCode` and — per recipient — the `goalId` of THEIR
 * goal with that code, so the bell deep-links to it rather than the bare
 * Goals page (see ./tier-policy-notify.ts for how the goal is picked).
 */
async function notifyGovernedEngineers(
  orgId: ObjectId,
  actorUserId: ObjectId,
  code: string,
  cycleKey: string | null,
  change: TierPolicyChange = "set",
): Promise<void> {
  try {
    const goals = await getGoalsCollection();
    // userId → the goal the policy governs for them (own tree first; a
    // shared goal with the code only when the tree has no match).
    const affected = new Map<string, GovernedGoal | null>();
    for await (const tree of goals.find({ orgId })) {
      const goal = findGovernedGoal(tree.l1s, code);
      if (goal) affected.set(String(tree.userId), goal);
    }
    const assigned = await getAssignedGoalsCollection();
    for await (const g of assigned.find({ orgId, status: "active", code })) {
      const goal: GovernedGoal = {
        goalId: assignedGoalId(g._id.toHexString()),
        goalTitle: g.title || null,
      };
      for (const uid of g.assigneeIds) {
        const key = String(uid);
        if (!affected.get(key)) affected.set(key, goal);
      }
    }
    const scope = cycleKey ? ` for ${cycleKey}` : "";
    for (const [uid, goal] of affected) {
      if (uid === String(actorUserId)) continue;
      const which = goal?.goalTitle ? `"${goal.goalTitle}"` : "Your matching goal";
      void createNotification({
        orgId,
        userId: new ObjectId(uid),
        kind: "tier_policy_updated",
        title: (change === "deleted"
          ? `Grading criteria removed: ${code}`
          : `Grading criteria updated: ${code}`
        ).slice(0, 200),
        body:
          change === "deleted"
            ? `Your manager removed the achievement-tier policy for Goal Code ${code}${scope}. ${which} is graded against its own ladder again.`
            : `Your manager changed the achievement-tier criteria governing Goal Code ${code}${scope}. ${which} is now graded against the new ladder.`,
        data: tierPolicyNotificationData({ code, cycleKey, change, goal }),
        createdBy: actorUserId,
      });
    }
  } catch {
    /* best-effort by design */
  }
}
