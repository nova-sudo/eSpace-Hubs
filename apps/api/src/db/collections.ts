/**
 * Collection accessors + boot-time bootstrap (indexes + Mongo's
 * `$jsonSchema` validators).
 *
 * Why a central registry vs ad-hoc Collection<X> calls at the call site:
 *   - Indexes declared in one place — easy to audit "what's indexed?"
 *   - Validators declared in one place — Mongo's runtime schema stays
 *     aligned with the TS interfaces in ./types.ts
 *   - One boot hook (`bootstrap()`) that the server entry point calls
 *
 * Every accessor returns a typed `Collection<T>`. Never reach for
 * `db.collection("users")` at the call site — go through the accessor
 * so we can swap the underlying name or schema without sweeping.
 */

import type { Collection } from "mongodb";
import { getDb } from "./client.js";
import { logger } from "../lib/logger.js";
import type {
  AssignedGoal,
  AuditLogEntry,
  AuthToken,
  CompanionDevice,
  CompanionPairing,
  AgentProfile,
  GuidedProgress,
  McpOAuthClient,
  McpOAuthGrant,
  McpToken,
  EvidenceItem,
  GithubLink,
  GoalClaim,
  TrustedDevice,
  GoalContextDoc,
  GoalCycleArchive,
  GoalInputEntry,
  GoalLocksDoc,
  ReviewPacket,
  GoalSpecRecord,
  GoalTierPolicy,
  GoalTierVerdict,
  GoalTree,
  GradingVerdict,
  HubConfig,
  Integration,
  ManagerGoalVerdict,
  ManagerGoalVerdictEvent,
  ManagerReportNote,
  Notification,
  NotificationPrefs,
  Org,
  SchedulerStamp,
  Session,
  Snapshot,
  User,
} from "./types.js";
import { COLLECTION_DEFS } from "./schemas/index.js";

// ─── typed accessors ────────────────────────────────────────────────

export async function getOrgsCollection(): Promise<Collection<Org>> {
  const db = await getDb();
  return db.collection<Org>("orgs");
}

export async function getUsersCollection(): Promise<Collection<User>> {
  const db = await getDb();
  return db.collection<User>("users");
}

export async function getSessionsCollection(): Promise<Collection<Session>> {
  const db = await getDb();
  return db.collection<Session>("sessions");
}

export async function getAuditLogCollection(): Promise<
  Collection<AuditLogEntry>
> {
  const db = await getDb();
  return db.collection<AuditLogEntry>("audit_log");
}

export async function getAuthTokensCollection(): Promise<Collection<AuthToken>> {
  const db = await getDb();
  return db.collection<AuthToken>("auth_tokens");
}

export async function getGoalsCollection(): Promise<Collection<GoalTree>> {
  const db = await getDb();
  return db.collection<GoalTree>("goals");
}

export async function getGoalSpecsCollection(): Promise<
  Collection<GoalSpecRecord>
> {
  const db = await getDb();
  return db.collection<GoalSpecRecord>("goal_specs");
}

export async function getGoalContextCollection(): Promise<
  Collection<GoalContextDoc>
> {
  const db = await getDb();
  return db.collection<GoalContextDoc>("goal_context");
}

export async function getGoalInputsCollection(): Promise<
  Collection<GoalInputEntry>
> {
  const db = await getDb();
  return db.collection<GoalInputEntry>("goal_inputs");
}

export async function getGoalLocksCollection(): Promise<
  Collection<GoalLocksDoc>
> {
  const db = await getDb();
  return db.collection<GoalLocksDoc>("goal_locks");
}

export async function getReviewPacketsCollection(): Promise<
  Collection<ReviewPacket>
> {
  const db = await getDb();
  return db.collection<ReviewPacket>("review_packets");
}

export async function getGoalCyclesCollection(): Promise<
  Collection<GoalCycleArchive>
> {
  const db = await getDb();
  return db.collection<GoalCycleArchive>("goal_cycles");
}

export async function getSnapshotsCollection(): Promise<Collection<Snapshot>> {
  const db = await getDb();
  return db.collection<Snapshot>("snapshots");
}

export async function getGradingVerdictsCollection(): Promise<
  Collection<GradingVerdict>
> {
  const db = await getDb();
  return db.collection<GradingVerdict>("grading_verdicts");
}

export async function getGoalTierVerdictsCollection(): Promise<
  Collection<GoalTierVerdict>
> {
  const db = await getDb();
  return db.collection<GoalTierVerdict>("goal_tier_verdicts");
}

export async function getEvidenceCollection(): Promise<
  Collection<EvidenceItem>
> {
  const db = await getDb();
  return db.collection<EvidenceItem>("evidence");
}

export async function getIntegrationsCollection(): Promise<
  Collection<Integration>
> {
  const db = await getDb();
  return db.collection<Integration>("integrations");
}

export async function getHubConfigsCollection(): Promise<Collection<HubConfig>> {
  const db = await getDb();
  return db.collection<HubConfig>("hub_configs");
}

export async function getCompanionDevicesCollection(): Promise<
  Collection<CompanionDevice>
> {
  const db = await getDb();
  return db.collection<CompanionDevice>("companion_devices");
}

export async function getCompanionPairingsCollection(): Promise<
  Collection<CompanionPairing>
> {
  const db = await getDb();
  return db.collection<CompanionPairing>("companion_pairings");
}

export async function getMcpTokensCollection(): Promise<Collection<McpToken>> {
  const db = await getDb();
  return db.collection<McpToken>("mcp_tokens");
}

export async function getMcpOAuthClientsCollection(): Promise<Collection<McpOAuthClient>> {
  const db = await getDb();
  return db.collection<McpOAuthClient>("mcp_oauth_clients");
}

export async function getMcpOAuthGrantsCollection(): Promise<Collection<McpOAuthGrant>> {
  const db = await getDb();
  return db.collection<McpOAuthGrant>("mcp_oauth_grants");
}

/** What the agent remembers for a person, and the views they pinned. */
export async function getAgentProfilesCollection(): Promise<Collection<AgentProfile>> {
  const db = await getDb();
  return db.collection<AgentProfile>("agent_profiles");
}

/** Step-by-step processes in chat: choices, skips and the completion plan. */
export async function getGuidedProgressCollection(): Promise<Collection<GuidedProgress>> {
  const db = await getDb();
  return db.collection<GuidedProgress>("guided_progress");
}

export async function getNotificationsCollection(): Promise<
  Collection<Notification>
> {
  const db = await getDb();
  return db.collection<Notification>("notifications");
}

/** Per-user mute / email preferences (lib/notifications.ts). */
export async function getNotificationPrefsCollection(): Promise<
  Collection<NotificationPrefs>
> {
  const db = await getDb();
  return db.collection<NotificationPrefs>("notification_prefs");
}

export async function getSchedulerStampsCollection(): Promise<
  Collection<SchedulerStamp>
> {
  const db = await getDb();
  return db.collection<SchedulerStamp>("scheduler_stamps");
}

export async function getManagerGoalVerdictsCollection(): Promise<
  Collection<ManagerGoalVerdict>
> {
  const db = await getDb();
  return db.collection<ManagerGoalVerdict>("manager_goal_verdicts");
}

/** A manager's 1:1 notes about a direct report (modules/manager/report-notes.ts). */
export async function getManagerReportNotesCollection(): Promise<
  Collection<ManagerReportNote>
> {
  const db = await getDb();
  return db.collection<ManagerReportNote>("manager_report_notes");
}

/** Append-only history behind `manager_goal_verdicts` (lib/manager-verdicts.ts). */
export async function getManagerGoalVerdictEventsCollection(): Promise<
  Collection<ManagerGoalVerdictEvent>
> {
  const db = await getDb();
  return db.collection<ManagerGoalVerdictEvent>("manager_goal_verdict_events");
}

/** What people say about their automatic goals, for their manager to confirm. */
export async function getGoalClaimsCollection(): Promise<Collection<GoalClaim>> {
  const db = await getDb();
  return db.collection<GoalClaim>("goal_claims");
}

export async function getGithubLinksCollection(): Promise<
  Collection<GithubLink>
> {
  const db = await getDb();
  return db.collection<GithubLink>("github_links");
}

export async function getTrustedDevicesCollection(): Promise<
  Collection<TrustedDevice>
> {
  const db = await getDb();
  return db.collection<TrustedDevice>("trusted_devices");
}

export async function getAssignedGoalsCollection(): Promise<
  Collection<AssignedGoal>
> {
  const db = await getDb();
  return db.collection<AssignedGoal>("assigned_goals");
}

export async function getGoalTierPoliciesCollection(): Promise<
  Collection<GoalTierPolicy>
> {
  const db = await getDb();
  return db.collection<GoalTierPolicy>("goal_tier_policies");
}

// ─── bootstrap: validators + indexes ─────────────────────────────────

/**
 * Mongo distinguishes "create new collection with options" from
 * "modify existing collection options". This helper picks the right
 * one. Idempotent — safe to call on every boot.
 */
async function ensureValidator(
  name: string,
  validator: (typeof COLLECTION_DEFS)[number]["validator"],
): Promise<void> {
  const db = await getDb();
  const exists =
    (await db.listCollections({ name }, { nameOnly: true }).toArray()).length >
    0;

  if (exists) {
    await db.command({
      collMod: name,
      validator,
      validationLevel: "strict",
      validationAction: "error",
    });
  } else {
    await db.createCollection(name, {
      validator,
      validationLevel: "strict",
      validationAction: "error",
    });
  }
}

async function applyValidators(): Promise<void> {
  for (const { name, validator } of COLLECTION_DEFS) {
    try {
      await ensureValidator(name, validator);
      logger.debug({ collection: name }, "[db] validator aligned");
    } catch (err) {
      logger.error(
        { collection: name, err: err instanceof Error ? err.message : err },
        "[db] validator alignment failed",
      );
      throw err;
    }
  }
}

/**
 * Idempotent — Mongo's `createIndex` is a no-op when the index already
 * exists with matching options.
 *
 * Index design notes:
 *   - Every index is compound on `orgId` first to make per-org isolation
 *     cheap and to align with the multi-tenancy plan (§2.2).
 *   - Sessions get a TTL index on `expiresAt` so Mongo evicts dead
 *     sessions automatically — no cron job needed.
 *   - Audit-log indexes cover the three Admin-dashboard query shapes:
 *     "all activity in time range", "what did this user do", "what
 *     happened to this target".
 */
async function ensureIndexes(): Promise<void> {
  const orgs = await getOrgsCollection();
  await orgs.createIndex({ slug: 1 }, { unique: true, name: "orgs_slug_uniq" });

  const users = await getUsersCollection();
  await users.createIndexes([
    {
      key: { orgId: 1, email: 1 },
      unique: true,
      name: "users_org_email_uniq",
    },
    {
      key: { orgId: 1, managerId: 1 },
      name: "users_org_manager",
    },
    {
      key: { orgId: 1, zohoEmployeeId: 1 },
      unique: true,
      // partialFilterExpression (NOT sparse) — Mongo's `sparse:true`
      // only skips MISSING fields, but our docs explicitly persist
      // `zohoEmployeeId: null` for users not yet linked to Zoho. Two
      // such users would collide on the index. The partial filter
      // narrows the index to only docs where zohoEmployeeId is a
      // string (i.e. actually linked).
      partialFilterExpression: { zohoEmployeeId: { $type: "string" } },
      name: "users_org_zoho_uniq",
    },
    {
      key: { orgId: 1, status: 1 },
      name: "users_org_status",
    },
  ]);

  const sessions = await getSessionsCollection();
  await sessions.createIndexes([
    { key: { userId: 1 }, name: "sessions_user" },
    {
      key: { expiresAt: 1 },
      // TTL: Mongo deletes the doc once `expiresAt` is in the past.
      // expireAfterSeconds=0 means "compare against the field value
      // itself, not field+offset".
      expireAfterSeconds: 0,
      name: "sessions_ttl",
    },
  ]);

  const auditLog = await getAuditLogCollection();
  await auditLog.createIndexes([
    { key: { orgId: 1, ts: -1 }, name: "audit_org_ts" },
    {
      key: { orgId: 1, actorUserId: 1, ts: -1 },
      name: "audit_org_actor_ts",
    },
    {
      key: { orgId: 1, targetType: 1, targetId: 1, ts: -1 },
      name: "audit_org_target_ts",
    },
  ]);

  const authTokens = await getAuthTokensCollection();
  await authTokens.createIndexes([
    { key: { userId: 1, kind: 1 }, name: "auth_tokens_user_kind" },
    {
      key: { expiresAt: 1 },
      // TTL — Mongo evicts past expiresAt. Means consumed-and-expired
      // rows clean themselves up; the application explicitly deletes
      // on use too, but this is the safety net.
      expireAfterSeconds: 0,
      name: "auth_tokens_ttl",
    },
  ]);

  // ─── M4 collections ───────────────────────────────────────────────
  // Every index leads with orgId so per-tenant queries stay cheap as
  // multi-tenancy unfolds. UNIQUE indexes prevent duplicate writes
  // even if a buggy controller forgets the upsert path.

  const goals = await getGoalsCollection();
  await goals.createIndex(
    { orgId: 1, userId: 1 },
    {
      unique: true,
      name: "goals_org_user_uniq",
      // When M9 adds cycles, extend the key with cycleId — for now
      // there's exactly one tree per (org, user).
    },
  );

  const goalSpecs = await getGoalSpecsCollection();
  await goalSpecs.createIndexes([
    {
      key: { orgId: 1, userId: 1, goalId: 1 },
      unique: true,
      name: "goal_specs_org_user_goal_uniq",
    },
    {
      // Hot path: dashboard load asks "all specs for me" and renders
      // a widget per spec.
      key: { orgId: 1, userId: 1 },
      name: "goal_specs_org_user",
    },
  ]);

  const goalContext = await getGoalContextCollection();
  await goalContext.createIndex(
    { orgId: 1, userId: 1, goalId: 1 },
    { unique: true, name: "goal_context_org_user_goal_uniq" },
  );

  const goalLocks = await getGoalLocksCollection();
  await goalLocks.createIndex(
    { orgId: 1, userId: 1 },
    { unique: true, name: "goal_locks_org_user_uniq" },
  );

  const goalCycles = await getGoalCyclesCollection();
  await goalCycles.createIndex(
    { orgId: 1, userId: 1, archivedAt: -1 },
    { name: "goal_cycles_org_user_archived" },
  );

  const reviewPackets = await getReviewPacketsCollection();
  await reviewPackets.createIndexes([
    {
      // "Latest packet for this dev" (own status line + manager board).
      key: { orgId: 1, userId: 1, submittedAt: -1 },
      name: "review_packets_org_user_submitted",
    },
    {
      // Manager-side sweep: unreviewed packets across my reports.
      key: { orgId: 1, managerId: 1, submittedAt: -1 },
      name: "review_packets_org_manager_submitted",
    },
  ]);

  const goalInputs = await getGoalInputsCollection();
  await goalInputs.createIndexes([
    {
      // "All entries for this goal, newest first" — every widget that
      // shows a time series. Compound on (org, user, goal, ts desc)
      // covers the query without an additional scan.
      key: { orgId: 1, userId: 1, goalId: 1, ts: -1 },
      name: "goal_inputs_org_user_goal_ts",
    },
    {
      // "All entries for this user across goals" — backfill / export
      // / activity feed.
      key: { orgId: 1, userId: 1, ts: -1 },
      name: "goal_inputs_org_user_ts",
    },
  ]);

  // ─── M5 collections ───────────────────────────────────────────────

  const snapshots = await getSnapshotsCollection();
  await snapshots.createIndexes([
    {
      // One snapshot per (orgId, userId, week). Manual-wins-over-auto
      // is enforced by the controller; this index just prevents
      // duplicate writes for the same week.
      key: { orgId: 1, userId: 1, week: 1 },
      unique: true,
      name: "snapshots_org_user_week_uniq",
    },
    {
      // "snapshots since date" — dashboards that paginate by capture
      // date instead of week label.
      key: { orgId: 1, userId: 1, capturedAt: -1 },
      name: "snapshots_org_user_captured",
    },
    {
      // Org-wide weekly rollup — LeadHub (M10) reads "all snapshots
      // for week X across the org" without scanning users.
      key: { orgId: 1, week: 1 },
      name: "snapshots_org_week",
    },
  ]);

  const gradingVerdicts = await getGradingVerdictsCollection();
  await gradingVerdicts.createIndexes([
    {
      // Cache lookup key: "have we already graded this PR against this
      // rubric?" Unique so a rubric edit replaces the prior verdict
      // cleanly.
      key: { orgId: 1, userId: 1, prId: 1, rubricHash: 1 },
      unique: true,
      name: "grading_verdicts_pr_rubric_uniq",
    },
    {
      // 180-day TTL — this is a CACHE, not a record. Verdicts the user
      // wants long-term get promoted to evidence (later milestone).
      // 180 days = 15,552,000 seconds.
      key: { gradedAt: 1 },
      expireAfterSeconds: 15_552_000,
      name: "grading_verdicts_ttl",
    },
  ]);

  const goalTierVerdicts = await getGoalTierVerdictsCollection();
  // One-time migration: the original unique index covered only
  // (org,user,goal), which is exactly ONE row per goal — the whole-goal
  // verdict. Per-window verdicts (Q1 graded separately from Q2) need
  // periodKey in the key too, or inserting a second row for the same goal
  // would collide with that old constraint. Drop blind: succeeds once, then
  // no-ops (already gone) on every later boot — same idempotent pattern this
  // function already relies on for `createIndex`.
  try {
    await goalTierVerdicts.dropIndex("goal_tier_verdicts_org_user_goal_uniq");
  } catch {
    // Already dropped, or never existed on a fresh database.
  }
  await goalTierVerdicts.createIndexes([
    {
      // Cache key: one verdict per (goal, cadence window) per user. A
      // data change bumps the tierHash and the controller upserts by this
      // key, so only the latest verdict per window is kept (no history
      // bloat). periodKey is "__goal__" for the whole-goal verdict, or a
      // real cadence-window key for a per-window one — see
      // db/types.ts's WHOLE_GOAL_TIER_KEY.
      key: { orgId: 1, userId: 1, goalId: 1, periodKey: 1 },
      unique: true,
      name: "goal_tier_verdicts_org_user_goal_period_uniq",
    },
    {
      // Hot path on page load: "all tier verdicts for me" to hydrate the
      // client cache in one round-trip.
      key: { orgId: 1, userId: 1 },
      name: "goal_tier_verdicts_org_user",
    },
    {
      // 180-day TTL — a cache, like grading_verdicts. Evicts verdicts for
      // goals the user stopped touching.
      key: { gradedAt: 1 },
      expireAfterSeconds: 15_552_000,
      name: "goal_tier_verdicts_ttl",
    },
  ]);

  const evidence = await getEvidenceCollection();
  await evidence.createIndexes([
    {
      // One row per (orgId, userId, id). Re-starring the same artifact
      // upserts the existing row (refreshing title / impact / date)
      // rather than creating a duplicate.
      key: { orgId: 1, userId: 1, id: 1 },
      unique: true,
      name: "evidence_org_user_id_uniq",
    },
    {
      // "Show me what I starred recently" — the evidence page loads
      // newest-first by starredAt.
      key: { orgId: 1, userId: 1, starredAt: -1 },
      name: "evidence_org_user_starred",
    },
  ]);

  // GridFS evidence FILES. The bucket's own `files`/`chunks` indexes are
  // created by the driver on first upload; this one covers the query the app
  // actually makes — "what's attached to this goal, for this user" — which
  // reads metadata the driver knows nothing about.
  const db = await getDb();
  await db
    .collection("goal_evidence.files")
    .createIndex(
      { "metadata.orgId": 1, "metadata.userId": 1, "metadata.goalId": 1, uploadDate: -1 },
      { name: "goal_evidence_org_user_goal" },
    );

  // ─── M6 collection ────────────────────────────────────────────────

  const integrations = await getIntegrationsCollection();
  await integrations.createIndex(
    { orgId: 1, userId: 1, providerId: 1 },
    {
      unique: true,
      name: "integrations_org_user_provider_uniq",
      // One row per (user, provider). Reconnecting overwrites the
      // existing row — there's only ever one active token per user
      // per provider.
    },
  );

  // ─── M10.5 collection ─────────────────────────────────────────────

  const hubConfigs = await getHubConfigsCollection();
  await hubConfigs.createIndex(
    { orgId: 1, hubId: 1 },
    {
      unique: true,
      name: "hub_configs_org_hub_uniq",
      // One override row per (orgId, hubId). Upsert semantics on the
      // PUT endpoint; missing row means "use shared registry default
      // for everything".
    },
  );

  // ─── Phase 3c collections ────────────────────────────────────────

  const companionDevices = await getCompanionDevicesCollection();
  await companionDevices.createIndexes([
    {
      key: { tokenHash: 1 },
      name: "companion_devices_token_uniq",
      unique: true,
      // Each bearer token is its own device — duplicates would mean
      // two devices share the same credential, defeating revocation.
    },
    {
      key: { userId: 1, createdAt: -1 },
      name: "companion_devices_user_recent",
      // "Show me my devices, newest first" — the user-facing list.
    },
  ]);

  const mcpTokens = await getMcpTokensCollection();
  await mcpTokens.createIndexes([
    {
      key: { tokenHash: 1 },
      name: "mcp_tokens_token_uniq",
      unique: true,
    },
    {
      key: { userId: 1, createdAt: -1 },
      name: "mcp_tokens_user_recent",
      // Settings → AI assistants list, newest first.
    },
  ]);

  const mcpOAuthClients = await getMcpOAuthClientsCollection();
  await mcpOAuthClients.createIndexes([
    { key: { clientId: 1 }, name: "mcp_oauth_clients_id_uniq", unique: true },
  ]);

  const mcpOAuthGrants = await getMcpOAuthGrantsCollection();
  await mcpOAuthGrants.createIndexes([
    // Each secret is looked up by its hash; absent until that stage.
    { key: { requestHash: 1 }, name: "mcp_oauth_grants_request", unique: true, partialFilterExpression: { requestHash: { $type: "string" } } },
    { key: { codeHash: 1 }, name: "mcp_oauth_grants_code", unique: true, partialFilterExpression: { codeHash: { $type: "string" } } },
    { key: { accessHash: 1 }, name: "mcp_oauth_grants_access", unique: true, partialFilterExpression: { accessHash: { $type: "string" } } },
    { key: { refreshHash: 1 }, name: "mcp_oauth_grants_refresh", unique: true, partialFilterExpression: { refreshHash: { $type: "string" } } },
    // Settings → AI assistants: the user's connected apps.
    { key: { userId: 1, stage: 1, approvedAt: -1 }, name: "mcp_oauth_grants_user" },
    // Pending requests and codes die in minutes, issued grants with their refresh token.
    { key: { expiresAt: 1 }, name: "mcp_oauth_grants_ttl", expireAfterSeconds: 0 },
  ]);

  const companionPairings = await getCompanionPairingsCollection();
  await companionPairings.createIndexes([
    {
      key: { expiresAt: 1 },
      name: "companion_pairings_ttl",
      // Pairings live for 5 minutes max. Mongo's TTL monitor cleans
      // them up automatically — no app-side housekeeping needed.
      expireAfterSeconds: 0,
    },
  ]);

  // ─── Manager hub (P2) collections ─────────────────────────────────

  const notifications = await getNotificationsCollection();
  // Audit #238: the original 180-day TTL expired a March "manager
  // graded" row before the annual review it exists to support. Widen to
  // 400 days (a full cycle + review season). TTL seconds can't be
  // changed via createIndex on an existing index — drop blind and
  // recreate, same idempotent pattern as the other index migrations.
  try {
    await notifications.dropIndex("notifications_ttl");
  } catch {
    /* index already gone or never existed — expected after first boot */
  }
  await notifications.createIndexes([
    {
      // The inbox: "my notifications, newest first" + unread count.
      key: { orgId: 1, userId: 1, createdAt: -1 },
      name: "notifications_org_user_created",
    },
    {
      // 400-day TTL — a rolling feed, but one that must outlive the
      // annual review cycle its rows are evidence for. New name, so the
      // blind drop above no-ops from the second boot onward.
      key: { createdAt: 1 },
      expireAfterSeconds: 34_560_000,
      name: "notifications_ttl_400d",
    },
  ]);

  const schedulerStamps = await getSchedulerStampsCollection();
  await schedulerStamps.createIndexes([
    {
      // The claim mechanism: jobs insert their event key; a duplicate-key
      // error means "already fired" (see src/scheduler/jobs.ts).
      key: { key: 1 },
      unique: true,
      name: "scheduler_stamps_key_uniq",
    },
    {
      // 120-day TTL — bounded ledger; a still-overdue goal re-nudges
      // roughly quarterly when its stamp expires.
      key: { at: 1 },
      expireAfterSeconds: 10_368_000,
      name: "scheduler_stamps_ttl",
    },
  ]);

  const managerVerdicts = await getManagerGoalVerdictsCollection();
  await managerVerdicts.createIndexes([
    {
      // One CURRENT manager verdict per (org, subject, goal). A re-grade
      // rewrites this projection; the prior grade survives in
      // manager_goal_verdict_events (the append-only history).
      key: { orgId: 1, subjectUserId: 1, goalId: 1 },
      unique: true,
      name: "manager_verdicts_org_subject_goal_uniq",
    },
    {
      // Hot path: the dev hydrates "all manager verdicts about me" in one
      // round-trip; the manager board reads "all for this report".
      key: { orgId: 1, subjectUserId: 1 },
      name: "manager_verdicts_org_subject",
    },
  ]);

  const managerVerdictEvents = await getManagerGoalVerdictEventsCollection();
  await managerVerdictEvents.createIndexes([
    {
      // History read + "latest per goal per period": every grade for one
      // (subject, goal), newest first, sliceable by period.
      key: { orgId: 1, subjectUserId: 1, goalId: 1, periodKey: 1, gradedAt: -1 },
      name: "manager_verdict_events_subject_goal_period",
    },
  ]);
  // Integrity guards for the append-only history (recordManagerVerdict
  // retries once on the duplicate-key error these raise):
  //   - ONE active (supersededAt: null) grade per (org, subject, goal, period)
  //   - ONE legacy backfill event per (org, subject, goal)
  // Created separately and non-fatally: a database that already holds a
  // duplicate from before the guard must not take the API down on boot —
  // it logs, and the guard lands once the duplicate is cleaned up.
  try {
    await managerVerdictEvents.createIndexes([
      {
        key: { orgId: 1, subjectUserId: 1, goalId: 1, periodKey: 1 },
        unique: true,
        partialFilterExpression: { supersededAt: { $type: "null" } },
        name: "manager_verdict_events_active_uniq",
      },
      {
        key: { orgId: 1, subjectUserId: 1, goalId: 1 },
        unique: true,
        partialFilterExpression: { legacy: true },
        name: "manager_verdict_events_legacy_uniq",
      },
    ]);
  } catch (err) {
    logger.error(
      { err: err instanceof Error ? err.message : String(err) },
      "[db] manager_verdict_events unique guards not created — duplicate active/legacy grades exist; clean them up and restart",
    );
  }

  const tierPolicies = await getGoalTierPoliciesCollection();
  // F6 migration: the original unique index was (org, code) — exactly one
  // policy per code EVER, which is the cross-year collision #223 calls
  // out. Cycle-scoped keys need cycleKey in the unique key. Drop blind:
  // succeeds once, no-ops (already gone) on later boots — the same
  // idempotent pattern the goal_tier_verdicts migration above uses.
  try {
    await tierPolicies.dropIndex("goal_tier_policies_org_code_uniq");
  } catch {
    /* index already gone — expected on every boot after the first */
  }
  await tierPolicies.createIndexes([
    {
      // One policy per (org, code, cycle). Legacy rows have no cycleKey
      // (indexes as null) — at most one exists per code, guaranteed by
      // the old unique index they were written under.
      key: { orgId: 1, code: 1, cycleKey: 1 },
      unique: true,
      name: "goal_tier_policies_org_code_cycle_uniq",
    },
  ]);

  const assignedGoals = await getAssignedGoalsCollection();
  await assignedGoals.createIndexes([
    // "What's assigned to me" — merged into every GET /goals + /goal-specs.
    { key: { orgId: 1, assigneeIds: 1, status: 1 }, name: "assigned_goals_org_assignee_status" },
    // "Shared with me" (viewers).
    { key: { orgId: 1, viewerIds: 1, status: 1 }, name: "assigned_goals_org_viewer_status" },
    // A creator's own list, newest first.
    { key: { orgId: 1, createdBy: 1, createdAt: -1 }, name: "assigned_goals_org_creator_created" },
  ]);

  const managerReportNotes = await getManagerReportNotesCollection();
  await managerReportNotes.createIndexes([
    {
      // The report board's Notes tab: one manager's notes on one report,
      // newest first.
      key: { orgId: 1, managerId: 1, reportId: 1, createdAt: -1 },
      name: "manager_report_notes_org_manager_report_created",
    },
    {
      // The report's own read of notes shared with them.
      key: { orgId: 1, reportId: 1, visibility: 1, createdAt: -1 },
      name: "manager_report_notes_org_report_visibility_created",
    },
  ]);

  const goalClaims = await getGoalClaimsCollection();
  await goalClaims.createIndexes([
    { key: { orgId: 1, userId: 1, createdAt: -1 }, name: "goal_claims_org_user_created" },
    { key: { orgId: 1, status: 1, userId: 1 }, name: "goal_claims_org_status_user" },
  ]);

  const notificationPrefs = await getNotificationPrefsCollection();
  await notificationPrefs.createIndexes([
    {
      key: { orgId: 1, userId: 1 },
      unique: true,
      name: "notification_prefs_org_user_uniq",
    },
  ]);

  const trustedDevices = await getTrustedDevicesCollection();
  await trustedDevices.createIndexes([
    { key: { userId: 1 }, name: "trusted_devices_user" },
    { key: { tokenHash: 1 }, unique: true, name: "trusted_devices_hash_uniq" },
    { key: { expiresAt: 1 }, expireAfterSeconds: 0, name: "trusted_devices_ttl" },
  ]);

  const guidedProgress = await getGuidedProgressCollection();
  await guidedProgress.createIndexes([
    { key: { orgId: 1, userId: 1 }, unique: true, name: "guided_progress_org_user_uniq" },
  ]);

  const agentProfiles = await getAgentProfilesCollection();
  await agentProfiles.createIndexes([
    { key: { orgId: 1, userId: 1 }, unique: true, name: "agent_profiles_org_user_uniq" },
  ]);

  const githubLinks = await getGithubLinksCollection();
  await githubLinks.createIndexes([
    {
      // The claim: one row per (user, goal, period), taken BEFORE the
      // GitHub call so a retry can never create a second issue.
      key: { idempotencyKey: 1 },
      unique: true,
      name: "github_links_idem_uniq",
    },
    {
      // A goal's links for its owner — the widget chip and the sync route.
      key: { orgId: 1, userId: 1, goalId: 1, periodIndex: 1 },
      name: "github_links_org_user_goal_period",
    },
    {
      // The manager grid: every assignee's links for one shared goal.
      key: { orgId: 1, assignedGoalId: 1 },
      name: "github_links_org_assigned",
      partialFilterExpression: { assignedGoalId: { $type: "objectId" } },
    },
    {
      // One live link per issue — an issue adopted twice would double-log.
      key: { orgId: 1, repo: 1, issueNumber: 1 },
      unique: true,
      name: "github_links_org_repo_issue_live_uniq",
      partialFilterExpression: { status: "linked" },
    },
    {
      // The scheduler's pick-oldest-first sweep.
      key: { status: 1, lastSyncedAt: 1 },
      name: "github_links_status_synced",
    },
  ]);

  logger.debug(
    "[db] indexes ensured for orgs, users, sessions, audit_log, auth_tokens, goals, goal_specs, goal_context, goal_inputs, snapshots, grading_verdicts, integrations, hub_configs, companion_devices, companion_pairings, mcp_tokens, mcp_oauth_clients, mcp_oauth_grants, notifications, manager_goal_verdicts, manager_goal_verdict_events, goal_tier_policies, assigned_goals, notification_prefs, manager_report_notes, goal_claims, github_links",
  );
}

/**
 * One-call boot pipeline. Order matters:
 *   1. validators (creates collections if missing)
 *   2. indexes
 *   3. one-shot migrations (e.g. M-CAP roles backfill) — idempotent
 *      and skip-if-already-applied. Failure here is non-fatal.
 *
 * The migration step runs in the background of boot — we kick it off
 * and don't await, so /healthz/readyz turns green as soon as the
 * core DB shape is right. Migration progress lands in the structured
 * log.
 */
export async function bootstrap(): Promise<void> {
  await applyValidators();
  await ensureIndexes();
  logger.info("[db] bootstrap complete (validators + indexes)");
  // Migrations after validators + indexes. We `await` so callers can
  // see counts in their boot logs; migrations are designed to be
  // fast (one updateOne per affected row, bounded by user count).
  await runMigrations();
}

async function runMigrations(): Promise<void> {
  try {
    const { migrateUserRoles } = await import("./migrations/m-cap-roles.js");
    const users = await getUsersCollection();
    const result = await migrateUserRoles(users);
    if (result.scanned > 0) {
      logger.info(
        {
          scanned: result.scanned,
          migrated: result.migrated,
          byOutcome: result.byOutcome,
        },
        "[migrate.m-cap] user roles backfill complete",
      );
    } else {
      logger.debug("[migrate.m-cap] no user rows to migrate");
    }
  } catch (err) {
    logger.warn(
      { err: err instanceof Error ? err.message : String(err) },
      "[migrate] migration step failed — server still booting, retries on next boot",
    );
  }

  // Account approval is retired — promote any rows still waiting in
  // `pending_admin` (frictionless signup, 2026-11).
  try {
    const { migratePendingAdminToActive } = await import(
      "./migrations/pending-admin-to-active.js"
    );
    const result = await migratePendingAdminToActive(await getUsersCollection());
    if (result.updated > 0) {
      logger.info(result, "[migrate.pending-admin] promoted waiting users to active");
    }
  } catch (err) {
    logger.warn(
      { err: err instanceof Error ? err.message : String(err) },
      "[migrate] pending-admin step failed — retries on next boot",
    );
  }

  // Backfill session.totpEnrolled for sessions minted before the
  // field existed. Independent of the M-CAP step — wrapping both in
  // one try would swallow either failure under the other's banner.
  try {
    const { runTotpEnrolledSessionsMigration } = await import(
      "./migrations/totp-enrolled-sessions.js"
    );
    const sessions = await getSessionsCollection();
    const users = await getUsersCollection();
    await runTotpEnrolledSessionsMigration(sessions, users);
  } catch (err) {
    logger.warn(
      { err: err instanceof Error ? err.message : String(err) },
      "[migrate] totp-enrolled-sessions step failed — retries on next boot",
    );
  }

  // Strip the legacy `demo` field from every session row. Demo mode
  // was removed in the demo-mode-cleanup PR; the validator still lists
  // `demo` in `properties` for backward-compat — this migration
  // proactively cleans up live rows so a future PR can drop the
  // property declaration entirely.
  try {
    const { runUnsetSessionDemoMigration } = await import(
      "./migrations/unset-session-demo.js"
    );
    const sessions = await getSessionsCollection();
    await runUnsetSessionDemoMigration(sessions);
  } catch (err) {
    logger.warn(
      { err: err instanceof Error ? err.message : String(err) },
      "[migrate] unset-session-demo step failed — retries on next boot",
    );
  }
}
