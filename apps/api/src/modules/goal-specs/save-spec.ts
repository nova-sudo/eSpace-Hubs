/**
 * Save one tracker spec: the write behind PUT /goal-specs/:goalId, shared
 * with the MCP save_tracker tool so both follow the same rules.
 *
 *   1. A locked (manager-edited) ladder survives unless `tiersEdit`.
 *   2. The spec runs through the shared `validateSpec`, the same check the
 *      classifier's output gets.
 *   3. `approval` is server-owned (resolveStoredApproval): a caller can only
 *      (re)submit, never approve.
 *   4. The hard Build-Your-Own gate (applyComposedGate): a NEW COMPOSED
 *      tracker is stored pending and routed to the manager, or the org's
 *      admins, whoever shaped it.
 *   5. Compare-and-set on the approval status, so a decision landing in
 *      between is never overwritten (409 approval_changed).
 *   6. One `goal_specs.upsert` audit row.
 *
 * `submit` routes and notifies a pending approval the caller asked for
 * (the website does that with its own POST /submit-approval call; the MCP
 * has no second step, so it asks here).
 */

import type { Request } from "express";
import { getGoalSpecsCollection } from "../../db/collections.js";
import { networkMeta, writeAudit } from "../../lib/audit.js";
import { HttpError } from "../../middleware/error-handler.js";
import { isAssignedGoalId, validateSpec } from "@espace-devhub/shared/goal-specs";
import type { ValidatedSpec } from "@espace-devhub/shared/goal-specs";
import { applyComposedGate, resolveStoredApproval } from "./approval.js";
import {
  notifyApprovalRoute,
  resolveApprovalRoute,
  type ApprovalRoute,
  type ApprovalRouteSession,
} from "./route-approval.js";
import { preserveLockedLadders } from "./preserve-locked-ladders.js";

/** A shared goal's plan belongs to its creator — assignees can't change it. */
export function assertNotAssigned(goalId: string): void {
  if (isAssignedGoalId(goalId)) {
    throw new HttpError(
      403,
      "assigned_goal_readonly",
      "This goal was shared with you; its plan can only be changed by the person who shared it.",
    );
  }
}

export interface SaveGoalSpecOptions {
  /** `?tiersEdit=1`: the one save allowed to change a locked ladder. */
  tiersEdit?: boolean;
  /** For the audit row's ip / user agent; null off the web routes. */
  req?: Request | null;
  /** Route + notify a pending approval this save asked for (see above). */
  submit?: boolean;
  /** Added to the audit row, e.g. `{ via: "mcp" }`. */
  auditExtra?: Record<string, unknown>;
}

export interface SaveGoalSpecResult {
  spec: ValidatedSpec & { approval?: Record<string, unknown> };
  generatedAt: Date;
  /** Whether a tracker was already stored for this goal. */
  replaced: boolean;
  /** The approval route that was notified by this save, if any. */
  routed: ApprovalRoute | null;
}

export async function saveGoalSpec(
  session: ApprovalRouteSession,
  goalId: string,
  candidate: Record<string, unknown>,
  opts: SaveGoalSpecOptions = {},
): Promise<SaveGoalSpecResult> {
  assertNotAssigned(goalId);
  // The classifier always sets goalId on the spec. A mismatch with the
  // target is an error rather than silently picking one.
  if (
    typeof candidate.goalId === "string" &&
    candidate.goalId.length > 0 &&
    candidate.goalId !== goalId
  ) {
    throw new HttpError(
      400,
      "validation_error",
      `Body goalId "${candidate.goalId}" does not match URL goalId "${goalId}".`,
    );
  }

  const col = await getGoalSpecsCollection();
  const stored = await col.findOne(
    { orgId: session.orgId, userId: session.userId, goalId },
    {
      projection: {
        "spec.approval": 1,
        "spec.widget": 1,
        "spec.tiers": 1,
        "spec.cadenceTiers": 1,
        "spec.tiersLocked": 1,
      },
    },
  );
  const merged = preserveLockedLadders(
    stored?.spec as Record<string, unknown> | undefined,
    { ...candidate, goalId },
    { tiersEdit: opts.tiersEdit === true },
  );

  const result = validateSpec(merged);
  if (!result.ok) {
    throw new HttpError(400, "validation_error", "Spec failed validation.", result.errors);
  }

  const now = new Date();
  const classifierVersion =
    typeof candidate.classifierVersion === "string"
      ? (candidate.classifierVersion as string).slice(0, 200)
      : null;

  const storedApproval = stored?.spec?.approval as Record<string, unknown> | undefined;
  const resolved = resolveStoredApproval(
    storedApproval,
    (result.spec as { approval?: unknown }).approval,
    now.getTime(),
  );
  // Hard BYO gate (see applyComposedGate for the per-flow exemptions): a
  // NEW COMPOSED tracker is stored pending whatever the body says, and —
  // because the client skipped the hand-off — routed here.
  const gate = applyComposedGate({
    widget: result.spec.widget,
    storedWidget: stored?.spec?.widget,
    storedExists: Boolean(stored),
    resolved,
    now: now.getTime(),
  });
  let approval = gate.approval;
  // A submission this save opened (not one already waiting).
  const newlySubmitted =
    !gate.forced &&
    opts.submit === true &&
    approval?.status === "pending" &&
    approval?.submittedAt !== storedApproval?.submittedAt;
  const route =
    gate.forced || newlySubmitted
      ? await resolveApprovalRoute(session, gate.forced ? undefined : approval?.submittedAt)
      : null;
  if (route && approval) {
    approval = { ...route.response.approval, submittedAt: approval.submittedAt };
  }
  const { approval: _clientApproval, ...withoutApproval } =
    result.spec as ValidatedSpec & { approval?: unknown };
  const spec = (
    approval ? { ...withoutApproval, approval } : withoutApproval
  ) as ValidatedSpec & { approval?: Record<string, unknown> };

  // Compare-and-set on the approval status we resolved against, so a
  // decision landing between the read above and this write isn't
  // overwritten. A mismatch on an existing row makes the upsert collide
  // with the unique (org,user,goal) index → 409, and the client refetches.
  const storedStatus = storedApproval?.status;
  let upserted;
  try {
    upserted = await col.findOneAndUpdate(
      {
        orgId: session.orgId,
        userId: session.userId,
        goalId,
        "spec.approval.status":
          typeof storedStatus === "string" ? storedStatus : { $exists: false },
      },
      {
        $set: {
          spec: spec as unknown as Record<string, unknown>,
          generatedAt: now,
          classifierVersion,
        },
        $setOnInsert: {
          orgId: session.orgId,
          userId: session.userId,
          goalId,
        },
      },
      { upsert: true, returnDocument: "after" },
    );
  } catch (err) {
    if ((err as { code?: number })?.code === 11000) {
      throw new HttpError(
        409,
        "approval_changed",
        "This goal's approval changed while you were editing. Reload and try again.",
      );
    }
    throw err;
  }

  if (route) {
    await notifyApprovalRoute({ req: opts.req ?? null, session, goalId, route });
  }

  await writeAudit({
    orgId: session.orgId,
    actorUserId: session.userId,
    actorRole: session.role,
    action: "goal_specs.upsert",
    targetType: "goal_spec",
    targetId: goalId,
    after: {
      widget: spec.widget,
      kind: spec.kind,
      ...(gate.forced ? { approvalForced: true } : {}),
      ...(newlySubmitted ? { approvalSubmitted: true } : {}),
      ...(opts.auditExtra ?? {}),
    },
    ...(opts.req ? networkMeta(opts.req) : {}),
  });

  return {
    spec: (upserted?.spec ?? spec) as SaveGoalSpecResult["spec"],
    generatedAt: now,
    replaced: Boolean(stored),
    routed: route,
  };
}
