/**
 * Admin controller — org-wide read/edit over the user roster + audit log.
 *
 *   PATCH  /api/v1/admin/users/:id     edit roles / status / hub access /
 *                                       displayName / manager for one user
 *   GET    /api/v1/admin/audit         filterable audit-log feed
 *
 * (The paginated roster, org chart and reassignment live in
 * ./roster-controller.ts; the no-manager approvals queue in
 * ./approvals-controller.ts; the CSV export in ./audit-export.ts.)
 *
 * Authorization: every route is gated by a granular `requireCapability`
 * in routes.ts (hub-audit §2.1). The controller assumes that gate has passed and only
 * applies the cross-org boundary (every query is `orgId =
 * session.orgId` — an admin in org A can never see org B).
 *
 * Public shape: PublicUser explicitly DROPS passwordHash, totpSecret,
 * and totpEnrolledAt. Those fields exist for the controller to query
 * (e.g. for "has set a password" / "has enrolled TOTP" booleans) but
 * the bytes never leave the process.
 *
 * Audit: every mutation writes a row with `before` and `after`
 * trimmed to just the admin-editable fields. We deliberately skip
 * audit on no-op patches (empty body or no diff vs. current state)
 * so the log doesn't fill with noise from a UI that re-saves on
 * every blur.
 */

import type { NextFunction, Request, Response } from "express";
import { ObjectId } from "mongodb";
import { findHubById, HUB_ORDER } from "@espace-devhub/shared/hubs";
import {
  getAuditLogCollection,
  getGoalContextCollection,
  getGoalInputsCollection,
  getAgentProfilesCollection,
  getGuidedProgressCollection,
  getGoalSpecsCollection,
  getGoalsCollection,
  getGradingVerdictsCollection,
  getOrgsCollection,
  getSessionsCollection,
  getSnapshotsCollection,
  getTrustedDevicesCollection,
  getUsersCollection,
} from "../../db/collections.js";
import type {
  AuditLogEntry,
  SignupCode,
  User,
  UserRole,
} from "../../db/types.js";
import { networkMeta, writeAudit } from "../../lib/audit.js";
import { logger } from "../../lib/logger.js";
import { createNotification } from "../../lib/notifications.js";
import { effectiveRoles, primaryRole } from "../../lib/user-roles.js";
import { syncSessionRolesForUser } from "../auth/session.js";
import { appOrigin } from "../../lib/app-url.js";
import { sendVerificationEmail } from "../auth/signup-policy.js";
import { emailService } from "../../lib/email.js";
import { mintToken } from "../../lib/tokens.js";
import { revokeTrustedDevices } from "../auth/trusted-devices.js";
import { HttpError } from "../../middleware/error-handler.js";
import {
  createSignupCodeSchema,
  listAuditQuerySchema,
  updateSignupCodeSchema,
  updateUserSchema,
} from "./schemas.js";
import { managerAssignmentError, type RosterUser } from "./org-chart.js";

// ─── public shapes ───────────────────────────────────────────────────

/**
 * What an admin client sees per user. Drops secrets (passwordHash,
 * totpSecret) but keeps the BOOLEAN derived from them so the UI can
 * render "TOTP enrolled? Y/N" + "has password? Y/N" without ever
 * touching the bytes.
 */
export interface PublicUser {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  roles: UserRole[];
  status: string;
  allowedHubs: string[];
  primaryHub: string | null;
  department: string | null;
  employeeId: string | null;
  level: string | null;
  managerId: string | null;
  hasPassword: boolean;
  hasTotp: boolean;
  totpEnrolledAt: string | null;
  invitedAt: string | null;
  invitedBy: string | null;
  lastLoginAt: string | null;
  onboardingCompletedAt: string | null;
  /** Engagement enum value ("espace" / "crealogix") — defaults to
   *  "espace" on legacy rows. Drives which env-prefixed integration
   *  config the API resolves for this user's data fetches. */
  engagement: string;
  createdAt: string;
  updatedAt: string;
}

export function toPublicUser(u: User): PublicUser {
  return {
    id: u._id.toHexString(),
    email: u.email,
    displayName: u.displayName,
    role: u.role,
    roles: effectiveRoles(u),
    status: u.status,
    allowedHubs: u.allowedHubs ?? [],
    primaryHub: u.primaryHub ?? null,
    department: u.department ?? null,
    employeeId: u.employeeId ?? null,
    level: u.level ?? null,
    managerId: u.managerId ? u.managerId.toHexString() : null,
    hasPassword: u.passwordHash !== null,
    hasTotp: u.totpSecret !== null,
    totpEnrolledAt: u.totpEnrolledAt ? u.totpEnrolledAt.toISOString() : null,
    invitedAt: u.invitedAt ? u.invitedAt.toISOString() : null,
    invitedBy: u.invitedBy ? u.invitedBy.toHexString() : null,
    lastLoginAt: u.lastLoginAt ? u.lastLoginAt.toISOString() : null,
    onboardingCompletedAt: u.onboardingCompletedAt
      ? u.onboardingCompletedAt.toISOString()
      : null,
    engagement: u.engagement ?? "espace",
    createdAt: u.createdAt.toISOString(),
    updatedAt: u.updatedAt.toISOString(),
  };
}

interface PublicAuditEntry {
  id: string;
  orgId: string;
  actorUserId: string | null;
  actorRole: UserRole | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  before: unknown;
  after: unknown;
  ip: string | null;
  ua: string | null;
  ts: string;
}

function toPublicAudit(row: AuditLogEntry): PublicAuditEntry {
  return {
    id: row._id.toHexString(),
    orgId: row.orgId.toHexString(),
    actorUserId: row.actorUserId ? row.actorUserId.toHexString() : null,
    actorRole: row.actorRole,
    action: row.action,
    targetType: row.targetType,
    targetId: row.targetId,
    before: row.before,
    after: row.after,
    ip: row.ip,
    ua: row.ua,
    ts: row.ts.toISOString(),
  };
}

// ─── shared helpers ──────────────────────────────────────────────────

function requireUserId(req: Request): ObjectId {
  const { id } = req.params as { id?: string };
  if (typeof id !== "string" || !/^[0-9a-f]{24}$/i.test(id)) {
    throw new HttpError(
      400,
      "validation_error",
      "User id must be a 24-char hex ObjectId.",
    );
  }
  return new ObjectId(id);
}

/**
 * Sanity guards on the patch payload. Throws an HttpError on any
 * invariant violation. Run AFTER the Zod schema parse and AFTER
 * loading the target user — some checks need both inputs.
 */
function validatePatch(input: {
  patch: ReturnType<typeof updateUserSchema.parse>;
  target: User;
  actorUserId: ObjectId;
}): void {
  const { patch, target, actorUserId } = input;

  // Hubs must exist in the shared registry.
  if (Array.isArray(patch.allowedHubs)) {
    for (const id of patch.allowedHubs) {
      if (!findHubById(id)) {
        throw new HttpError(
          400,
          "unknown_hub",
          `Hub "${id}" is not registered. Known hubs: ${HUB_ORDER.join(", ")}.`,
        );
      }
    }
    // Empty is "lock out of every hub" — almost certainly a mistake.
    if (patch.allowedHubs.length === 0) {
      throw new HttpError(
        400,
        "validation_error",
        "allowedHubs cannot be empty — a user needs at least one hub.",
      );
    }
  }

  // primaryHub must exist if explicitly set (non-null).
  if (typeof patch.primaryHub === "string") {
    if (!findHubById(patch.primaryHub)) {
      throw new HttpError(
        400,
        "unknown_hub",
        `Hub "${patch.primaryHub}" is not registered.`,
      );
    }
    // Cross-field: must be a member of the effective allowedHubs.
    const effectiveAllowed =
      patch.allowedHubs ?? target.allowedHubs ?? [];
    if (effectiveAllowed.length > 0 && !effectiveAllowed.includes(patch.primaryHub)) {
      throw new HttpError(
        400,
        "validation_error",
        `primaryHub "${patch.primaryHub}" must appear in allowedHubs.`,
      );
    }
  }

  // Self-lockout prevention. An admin editing their own row cannot:
  //   - remove the "admin" role
  //   - flip status to disabled
  if (target._id.equals(actorUserId)) {
    if (Array.isArray(patch.roles) && !patch.roles.includes("admin")) {
      throw new HttpError(
        400,
        "self_lockout",
        "You can't remove your own admin role. Have another admin do it.",
      );
    }
    if (patch.status === "disabled") {
      throw new HttpError(
        400,
        "self_lockout",
        "You can't disable your own account. Have another admin do it.",
      );
    }
  }
}

/**
 * Build the $set patch + the before/after diff for the audit row.
 * Returns null on a no-op (no field actually changes vs. current state).
 *
 * Fields are compared with strict-ish equality:
 *   - scalars: ===
 *   - arrays:  same length AND same elements in order (we don't
 *              re-sort; the UI sends roles/hubs in the order it
 *              wants to persist)
 */
function diffPatch(input: {
  patch: ReturnType<typeof updateUserSchema.parse>;
  target: User;
}): {
  set: Record<string, unknown>;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
} | null {
  const { patch, target } = input;
  const set: Record<string, unknown> = {};
  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};

  function recordIfChanged<K extends string>(
    key: K,
    nextVal: unknown,
    currentVal: unknown,
  ): void {
    if (arraysOrEqual(nextVal, currentVal)) return;
    set[key] = nextVal;
    before[key] = currentVal;
    after[key] = nextVal;
  }

  if (patch.roles !== undefined) {
    recordIfChanged("roles", patch.roles, effectiveRoles(target));
    // Keep `role` (primary, display-only) in lockstep. Derived by
    // seniority (primaryRole), NOT patch.roles[0] — the roles array is
    // written in whatever order the caller assembled it (the admin
    // UI's role-toggle appends newly-checked roles to the end), so
    // "first element" doesn't reliably mean "primary" the moment a
    // user holds more than one role. Getting this wrong here is what
    // caused a freshly-admin-granted user to keep minting sessions
    // with role "dev" — see requireRole's doc comment.
    if (set.roles && Array.isArray(patch.roles)) {
      // patch.roles is typed string[] because updateUserSchema's roleEnum
      // widens to string for the z.enum(... as readonly [string,
      // ...string[]]) cast — Zod has already runtime-validated every
      // element against ALL_USER_ROLES, so this cast is safe.
      set.role = primaryRole({
        role: target.role,
        roles: patch.roles as UserRole[],
      });
    }
  }
  if (patch.status !== undefined) {
    recordIfChanged("status", patch.status, target.status);
  }
  if (patch.allowedHubs !== undefined) {
    recordIfChanged(
      "allowedHubs",
      patch.allowedHubs,
      target.allowedHubs ?? [],
    );
  }
  if (patch.primaryHub !== undefined) {
    recordIfChanged("primaryHub", patch.primaryHub, target.primaryHub ?? null);
  }
  if (patch.displayName !== undefined) {
    recordIfChanged("displayName", patch.displayName, target.displayName);
  }
  if (patch.engagement !== undefined) {
    recordIfChanged("engagement", patch.engagement, target.engagement ?? "espace");
  }
  if (patch.managerId !== undefined) {
    const nextHex = patch.managerId; // string | null
    const curHex = target.managerId ? target.managerId.toHexString() : null;
    if (nextHex !== curHex) {
      // Stored as ObjectId | null; the audit diff keeps the hex/nulls.
      set.managerId = nextHex ? new ObjectId(nextHex) : null;
      before.managerId = curHex;
      after.managerId = nextHex;
    }
  }

  if (Object.keys(set).length === 0) return null;
  return { set, before, after };
}

function arraysOrEqual(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) return false;
    }
    return true;
  }
  return a === b;
}

// GET /api/v1/admin/users (paginated) lives in ./roster-controller.ts.

/** Whole-org roster rows for the manager-assignment checks. */
async function loadRosterForValidation(orgId: ObjectId): Promise<RosterUser[]> {
  const col = await getUsersCollection();
  const rows = await col
    .find(
      { orgId },
      { projection: { displayName: 1, email: 1, status: 1, role: 1, roles: 1, managerId: 1 } },
    )
    .toArray();
  return rows.map((u) => ({
    id: u._id.toHexString(),
    displayName: u.displayName,
    email: u.email,
    status: u.status,
    roles: effectiveRoles(u),
    managerId: u.managerId ? u.managerId.toHexString() : null,
  }));
}

/**
 * Tell the report (and the incoming manager) that the reporting line
 * changed (hub-audit §3.4). Best-effort, never blocks the PATCH.
 */
async function notifyManagerChange(input: {
  orgId: ObjectId;
  actorUserId: ObjectId;
  report: User;
  fromManagerHex: string | null;
  toManagerHex: string | null;
}): Promise<void> {
  try {
    const col = await getUsersCollection();
    const to = input.toManagerHex
      ? await col.findOne(
          { _id: new ObjectId(input.toManagerHex), orgId: input.orgId },
          { projection: { displayName: 1, email: 1 } },
        )
      : null;
    const toName = to ? to.displayName || to.email : null;
    const reportName = input.report.displayName || input.report.email;
    const data = {
      fromManagerId: input.fromManagerHex,
      toManagerId: input.toManagerHex,
      subjectUserId: input.report._id.toHexString(),
    };
    await createNotification({
      orgId: input.orgId,
      userId: input.report._id,
      kind: "manager_changed",
      title: toName ? `You now report to ${toName}` : "You no longer have a manager assigned",
      body: toName
        ? `An admin set ${toName} as your manager. New goal approvals go to them.`
        : "An admin removed your manager. Until a new one is assigned, your goal approvals go to the org's admins.",
      data,
      createdBy: input.actorUserId,
    });
    if (to) {
      await createNotification({
        orgId: input.orgId,
        userId: to._id,
        kind: "manager_changed",
        title: `${reportName} now reports to you`,
        body: `An admin added ${reportName} to your team.`,
        data,
        createdBy: input.actorUserId,
      });
    }
  } catch (err) {
    logger.warn(
      { err: err instanceof Error ? err.message : String(err) },
      "[admin] manager-change notification failed",
    );
  }
}

// ─── PATCH /api/v1/admin/users/:id ───────────────────────────────────

export async function updateUserHandler(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const session = req.session;
    if (!session) {
      throw new HttpError(401, "unauthenticated", "Login required.");
    }
    const targetId = requireUserId(req);
    const patch = updateUserSchema.parse(req.body);

    const col = await getUsersCollection();
    const target = await col.findOne({
      _id: targetId,
      orgId: session.orgId,
    });
    if (!target) {
      throw new HttpError(404, "not_found", "User not found in this org.");
    }

    // P5 + hub-audit §1.4/§2.4: a manager must be an ACTIVE user in the
    // same org who holds the manager role, never the user themselves, and
    // the edge must not close a reporting loop (A→B→A, or deeper). The
    // roster is loaded only when a manager is actually being set.
    if (patch.managerId) {
      const roster = await loadRosterForValidation(session.orgId);
      const reason = managerAssignmentError(
        targetId.toHexString(),
        patch.managerId,
        roster,
      );
      if (reason) {
        throw new HttpError(400, "invalid_manager", reason);
      }
    }

    validatePatch({ patch, target, actorUserId: session.userId });

    const diff = diffPatch({ patch, target });
    if (!diff) {
      // No-op patch — return current public shape WITHOUT touching
      // updatedAt or writing an audit row. Lets the UI re-save freely.
      res.json({ user: toPublicUser(target) });
      return;
    }

    const now = new Date();
    const updated = await col.findOneAndUpdate(
      { _id: targetId, orgId: session.orgId },
      { $set: { ...diff.set, updatedAt: now } },
      { returnDocument: "after" },
    );
    if (!updated) {
      throw new HttpError(
        500,
        "internal_error",
        "User update returned no document.",
      );
    }

    // A disabled account must not come back through a trusted browser.
    if (diff.set.status === "disabled") {
      await revokeTrustedDevices(await getTrustedDevicesCollection(), targetId);
    }

    // The role changed under this user — push it into any of THEIR live
    // sessions immediately (mirrors setSessionTotpEnrolled). Without this,
    // requireRole() keeps authorizing off the stale role captured at their
    // last login until they log out and back in. See session.js's doc
    // comment on syncSessionRolesForUser for the full story.
    if (diff.set.role !== undefined || diff.set.roles !== undefined) {
      await syncSessionRolesForUser(
        targetId,
        updated.role,
        effectiveRoles(updated),
      );
    }

    await writeAudit({
      orgId: session.orgId,
      actorUserId: session.userId,
      actorRole: session.role,
      action: "user.update",
      targetType: "user",
      targetId: targetId.toHexString(),
      before: diff.before,
      after: diff.after,
      ...networkMeta(req),
    });

    if ("managerId" in diff.set && updated.status !== "disabled") {
      void notifyManagerChange({
        orgId: session.orgId,
        actorUserId: session.userId,
        report: updated,
        fromManagerHex: (diff.before.managerId as string | null) ?? null,
        toManagerHex: (diff.after.managerId as string | null) ?? null,
      });
    }

    res.json({ user: toPublicUser(updated) });
  } catch (err) {
    next(err);
  }
}

// ─── POST /api/v1/admin/users/:id/totp/reset ─────────────────────────

/**
 * Admin-side TOTP reset. Clears the target user's totpSecret and
 * totpEnrolledAt so they re-enrol on next login (the AuthGuard's
 * client-side gate traps them at /totp-setup until they re-enrol;
 * post-#2 the server will also enforce this).
 *
 * Use case: a user lost their phone / authenticator app and can no
 * longer pass the second factor. They contact an admin, who confirms
 * identity out-of-band (in person, video call, etc.) and runs this
 * reset. The next login skips the TOTP step (because totpEnrolledAt
 * is now null) — they go straight into the enrol flow.
 *
 * Self-protection: an admin cannot reset their OWN TOTP via this
 * endpoint. If they need to, they call /auth/totp/disable (which
 * requires a current code) or have ANOTHER admin do it. This
 * prevents a hijacked admin session from neutering its own 2FA on
 * the spot — the attacker would need a second compromised admin.
 *
 * No body required. The :id path param identifies the target user.
 *
 * Audit: writes `user.totp_reset_by_admin` with before/after = the
 * old totpEnrolledAt timestamp (null after).
 */
export async function resetUserTotpHandler(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const session = req.session;
    if (!session) {
      throw new HttpError(401, "unauthenticated", "Login required.");
    }
    const targetId = requireUserId(req);

    if (targetId.equals(session.userId)) {
      throw new HttpError(
        400,
        "self_lockout",
        "You can't reset your own TOTP via the admin endpoint. Use /auth/totp/disable (requires a current code), or have another admin do it.",
      );
    }

    const col = await getUsersCollection();
    const target = await col.findOne({
      _id: targetId,
      orgId: session.orgId,
    });
    if (!target) {
      throw new HttpError(404, "not_found", "User not found in this org.");
    }

    // If the user has nothing to reset, return 200 anyway — the admin's
    // intent is "make sure TOTP is off for this user" and that's
    // already the case. Idempotent.
    if (target.totpSecret === null && target.totpEnrolledAt === null) {
      res.json({ user: toPublicUser(target), reset: false });
      return;
    }

    const now = new Date();
    const updated = await col.findOneAndUpdate(
      { _id: targetId, orgId: session.orgId },
      {
        $set: {
          totpSecret: null,
          totpEnrolledAt: null,
          // Backup codes belong to the enrolment — a reset wipes them
          // too, so an old printed sheet can't bypass the re-enrol.
          totpBackupCodes: null,
          totpBackupCodesGeneratedAt: null,
          // A half-finished self-service device move must not survive an
          // admin reset either — its secret would become live on confirm.
          totpPendingSecret: null,
          totpPendingExpiresAt: null,
          updatedAt: now,
        },
      },
      { returnDocument: "after" },
    );
    if (!updated) {
      throw new HttpError(
        500,
        "internal_error",
        "TOTP reset returned no document.",
      );
    }

    // Flip every live session for the target user to totpEnrolled:
    // false so the new requireTotpEnrolled gate immediately routes
    // them through /totp-setup. Without this, an in-flight session
    // from a different device would keep passing the gate (until
    // expiry) even though the user record now has no TOTP secret.
    try {
      const sessions = await getSessionsCollection();
      await sessions.updateMany(
        { userId: targetId },
        { $set: { totpEnrolled: false } },
      );
    } catch (err) {
      // Don't fail the reset on a session-update miss — the next
      // login will mint a fresh session with the correct flag.
      logger.warn(
        {
          targetId: targetId.toHexString(),
          err: err instanceof Error ? err.message : String(err),
        },
        "[admin] totp reset: session backfill failed",
      );
    }

    await writeAudit({
      orgId: session.orgId,
      actorUserId: session.userId,
      actorRole: session.role,
      action: "user.totp_reset_by_admin",
      targetType: "user",
      targetId: targetId.toHexString(),
      before: {
        totpEnrolledAt: target.totpEnrolledAt
          ? target.totpEnrolledAt.toISOString()
          : null,
      },
      after: { totpEnrolledAt: null },
      ...networkMeta(req),
    });

    // Browsers trusted under the old authenticator must re-prove.
    await revokeTrustedDevices(await getTrustedDevicesCollection(), targetId);

    res.json({ user: toPublicUser(updated), reset: true });
  } catch (err) {
    next(err);
  }
}

// ─── DELETE /api/v1/admin/users/:id/personal-data ────────────────────
//
// Wipe a target user's accumulated dashboard data across the
// collections that used to mirror localStorage (and so were susceptible
// to the cross-user upload bug fixed in PR #117). Cleans up:
//
//   - goals             (one row per user)
//   - snapshots         (many)
//   - grading_verdicts  (many — verdict cache)
//   - goal_specs        (many — AI classifier output)
//   - goal_context      (many — per-goal answers)
//   - goal_inputs       (many — time-series entries)
//
// Deliberately NOT touched:
//   - users             (the account itself — admin uses PATCH /users/:id
//                        for that)
//   - integrations      (OAuth tokens — never written by the mirror bug)
//   - sessions          (kicking users out is a separate admin action)
//   - audit_log         (history is preserved)
//
// Idempotent + admin-only + cross-org-safe (every filter pins orgId).
// Audited.

// ─── POST /admin/users/:id/resend-verification ───────────────────────

/**
 * Re-send the verification link to a self-signup who never opened it
 * (status `pending_email`). 409 for anyone already verified.
 */
export async function resendUserVerificationHandler(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const session = req.session;
    if (!session) {
      throw new HttpError(401, "unauthenticated", "Login required.");
    }
    const targetId = requireUserId(req);
    const target = await (await getUsersCollection()).findOne({
      _id: targetId,
      orgId: session.orgId,
    });
    if (!target) {
      throw new HttpError(404, "not_found", "User not found in this org.");
    }
    if (target.status !== "pending_email") {
      throw new HttpError(409, "already_verified", "This user's email is already verified.");
    }
    const org = await (await getOrgsCollection()).findOne({ _id: session.orgId });
    const meta = networkMeta(req);
    const sent = await sendVerificationEmail(
      {
        mintToken,
        send: (m) => emailService.send(m),
        appUrl: appOrigin(),
        orgName: org?.name ?? "eSpace",
      },
      target,
      meta,
    );
    await writeAudit({
      orgId: session.orgId,
      actorUserId: session.userId,
      actorRole: session.role,
      action: "user.verification_resent",
      targetType: "user",
      targetId: targetId.toHexString(),
      after: { email: target.email, sent: sent.ok },
      ...meta,
    });
    res.json({ ok: true, sent: sent.ok });
  } catch (err) {
    next(err);
  }
}

export async function resetUserPersonalDataHandler(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const session = req.session;
    if (!session) {
      throw new HttpError(401, "unauthenticated", "Login required.");
    }
    const targetId = requireUserId(req);

    // Verify target exists in this org before deleting anything.
    const users = await getUsersCollection();
    const target = await users.findOne({
      _id: targetId,
      orgId: session.orgId,
    });
    if (!target) {
      throw new HttpError(404, "not_found", "User not found in this org.");
    }

    // Collect every affected collection up front so we can audit
    // exact delete counts. Parallel deletes — the collections are
    // independent and the bottleneck would otherwise be the round
    // trips.
    const [
      goals,
      snapshots,
      grading,
      specs,
      context,
      inputs,
      guided,
      agentProfiles,
    ] = await Promise.all([
      getGoalsCollection(),
      getSnapshotsCollection(),
      getGradingVerdictsCollection(),
      getGoalSpecsCollection(),
      getGoalContextCollection(),
      getGoalInputsCollection(),
      getGuidedProgressCollection(),
      getAgentProfilesCollection(),
    ]);

    const filter = { orgId: session.orgId, userId: targetId };

    const [
      goalsRes,
      snapshotsRes,
      gradingRes,
      specsRes,
      contextRes,
      inputsRes,
      guidedRes,
      agentProfilesRes,
    ] = await Promise.all([
      goals.deleteMany(filter),
      snapshots.deleteMany(filter),
      grading.deleteMany(filter),
      specs.deleteMany(filter),
      context.deleteMany(filter),
      inputs.deleteMany(filter),
      guided.deleteMany(filter),
      agentProfiles.deleteMany(filter),
    ]);

    const deleted = {
      goals: goalsRes.deletedCount,
      snapshots: snapshotsRes.deletedCount,
      gradingVerdicts: gradingRes.deletedCount,
      goalSpecs: specsRes.deletedCount,
      goalContext: contextRes.deletedCount,
      goalInputs: inputsRes.deletedCount,
      guidedProgress: guidedRes.deletedCount,
      agentProfiles: agentProfilesRes.deletedCount,
    };

    await writeAudit({
      orgId: session.orgId,
      actorUserId: session.userId,
      actorRole: session.role,
      action: "user.personal_data_reset_by_admin",
      targetType: "user",
      targetId: targetId.toHexString(),
      after: { deleted },
      ...networkMeta(req),
    });

    res.json({
      ok: true,
      user: toPublicUser(target),
      deleted,
    });
  } catch (err) {
    next(err);
  }
}

// ─── GET /api/v1/admin/audit ─────────────────────────────────────────

export async function listAuditHandler(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const session = req.session;
    if (!session) {
      throw new HttpError(401, "unauthenticated", "Login required.");
    }
    const q = listAuditQuerySchema.parse(req.query);

    const filter: Record<string, unknown> = { orgId: session.orgId };
    if (q.action) filter.action = q.action;
    if (q.actorUserId) filter.actorUserId = new ObjectId(q.actorUserId);
    if (q.targetType) filter.targetType = q.targetType;
    if (q.targetId) filter.targetId = q.targetId;
    if (q.since || q.until) {
      const tsRange: Record<string, Date> = {};
      if (q.since) tsRange.$gte = new Date(q.since);
      if (q.until) tsRange.$lt = new Date(q.until);
      filter.ts = tsRange;
    }

    // Fetch one extra so we can tell the caller whether more pages
    // exist without an extra count() round-trip.
    const col = await getAuditLogCollection();
    const rows = await col
      .find(filter)
      .sort({ ts: -1, _id: -1 })
      .limit(q.limit + 1)
      .toArray();

    const hasMore = rows.length > q.limit;
    const page = hasMore ? rows.slice(0, q.limit) : rows;
    res.json({
      entries: page.map(toPublicAudit),
      hasMore,
      // Convenience for the client: the next page's `until` value is
      // the oldest row's ts on this page. Saves the client a fencepost.
      nextUntil:
        hasMore && page.length > 0
          ? page[page.length - 1]?.ts.toISOString() ?? null
          : null,
    });
  } catch (err) {
    next(err);
  }
}

// ─── signup codes ────────────────────────────────────────────────────

/**
 * Public-safe shape — the embedded `createdBy` ObjectId is hex-encoded
 * and Date fields become ISO strings. The raw `code` string itself is
 * NOT sensitive (admins distribute it OOB; knowing the code is the
 * whole point), so we expose it as-is.
 */
interface PublicSignupCode {
  code: string;
  createdAt: string;
  createdBy: string;
  expiresAt: string | null;
  disabledAt: string | null;
  usedCount: number;
}

function toPublicSignupCode(c: SignupCode): PublicSignupCode {
  return {
    code: c.code,
    createdAt: c.createdAt.toISOString(),
    createdBy: c.createdBy.toHexString(),
    expiresAt: c.expiresAt ? c.expiresAt.toISOString() : null,
    disabledAt: c.disabledAt ? c.disabledAt.toISOString() : null,
    usedCount: c.usedCount ?? 0,
  };
}

// ─── GET /api/v1/admin/signup-codes ──────────────────────────────────

export async function listSignupCodesHandler(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const session = req.session;
    if (!session) {
      throw new HttpError(401, "unauthenticated", "Login required.");
    }
    const orgs = await getOrgsCollection();
    const org = await orgs.findOne({ _id: session.orgId });
    const codes = Array.isArray(org?.signupCodes) ? org.signupCodes : [];
    // Sort active codes first, then disabled, each newest-first.
    const sorted = [...codes].sort((a, b) => {
      const aActive = a.disabledAt == null ? 0 : 1;
      const bActive = b.disabledAt == null ? 0 : 1;
      if (aActive !== bActive) return aActive - bActive;
      return b.createdAt.getTime() - a.createdAt.getTime();
    });
    res.json({ codes: sorted.map(toPublicSignupCode) });
  } catch (err) {
    next(err);
  }
}

// ─── POST /api/v1/admin/signup-codes ─────────────────────────────────

export async function createSignupCodeHandler(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const session = req.session;
    if (!session) {
      throw new HttpError(401, "unauthenticated", "Login required.");
    }
    const body = createSignupCodeSchema.parse(req.body);
    const now = new Date();

    const expiresAt = body.expiresAt ? new Date(body.expiresAt) : null;
    if (expiresAt && expiresAt.getTime() <= now.getTime()) {
      throw new HttpError(
        400,
        "invalid_expires_at",
        "expiresAt must be in the future (or null for never).",
      );
    }

    // Global uniqueness — checking ALL orgs because the /signup
    // lookup matches any org with this code. Two different orgs
    // sharing the same code would let a stranger pick the wrong
    // org by typing it.
    const orgs = await getOrgsCollection();
    const collision = await orgs.findOne({
      "signupCodes.code": body.code,
    });
    if (collision) {
      throw new HttpError(
        409,
        "code_taken",
        "That code is already in use. Pick another.",
      );
    }

    const newCode: SignupCode = {
      code: body.code,
      createdAt: now,
      createdBy: session.userId,
      expiresAt,
      disabledAt: null,
      usedCount: 0,
    };

    const result = await orgs.findOneAndUpdate(
      { _id: session.orgId },
      {
        $push: { signupCodes: newCode },
        $set: { updatedAt: now },
      },
      { returnDocument: "after" },
    );
    if (!result) {
      throw new HttpError(500, "internal_error", "Org not found.");
    }

    await writeAudit({
      orgId: session.orgId,
      actorUserId: session.userId,
      actorRole: session.role,
      action: "signup_code.create",
      targetType: "org",
      targetId: session.orgId.toHexString(),
      after: { code: body.code, expiresAt: expiresAt?.toISOString() ?? null },
      ...networkMeta(req),
    });

    res.json({ code: toPublicSignupCode(newCode) });
  } catch (err) {
    next(err);
  }
}

// ─── PATCH /api/v1/admin/signup-codes/:code ──────────────────────────

export async function updateSignupCodeHandler(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const session = req.session;
    if (!session) {
      throw new HttpError(401, "unauthenticated", "Login required.");
    }
    const code = req.params.code;
    if (typeof code !== "string" || !code.trim()) {
      throw new HttpError(400, "invalid_code", "Code path param is required.");
    }
    const { disabled } = updateSignupCodeSchema.parse(req.body);
    const now = new Date();
    const orgs = await getOrgsCollection();

    // Find current state so the audit row carries a meaningful before/after.
    const org = await orgs.findOne({
      _id: session.orgId,
      "signupCodes.code": code,
    });
    if (!org) {
      throw new HttpError(404, "not_found", "Signup code not found.");
    }
    const before = (org.signupCodes ?? []).find((c) => c.code === code);
    if (!before) {
      throw new HttpError(404, "not_found", "Signup code not found.");
    }

    const newDisabledAt = disabled ? now : null;
    // Idempotency: no-op if already in the requested state.
    if (
      (disabled && before.disabledAt != null) ||
      (!disabled && before.disabledAt == null)
    ) {
      res.json({ code: toPublicSignupCode(before) });
      return;
    }

    const result = await orgs.findOneAndUpdate(
      { _id: session.orgId, "signupCodes.code": code },
      {
        $set: {
          "signupCodes.$.disabledAt": newDisabledAt,
          updatedAt: now,
        },
      },
      { returnDocument: "after" },
    );
    const updated = result?.signupCodes?.find((c) => c.code === code);
    if (!updated) {
      throw new HttpError(500, "internal_error", "Update returned no code.");
    }

    await writeAudit({
      orgId: session.orgId,
      actorUserId: session.userId,
      actorRole: session.role,
      action: disabled ? "signup_code.disable" : "signup_code.enable",
      targetType: "org",
      targetId: session.orgId.toHexString(),
      before: { code, disabledAt: before.disabledAt?.toISOString() ?? null },
      after: { code, disabledAt: newDisabledAt?.toISOString() ?? null },
      ...networkMeta(req),
    });

    res.json({ code: toPublicSignupCode(updated) });
  } catch (err) {
    next(err);
  }
}
