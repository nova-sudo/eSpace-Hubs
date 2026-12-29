/**
 * Document interfaces for every collection. Single source of truth —
 * each interface here is paired with:
 *
 *   - a $jsonSchema validator in src/db/schemas/<name>.schema.ts that
 *     gives Mongo a defense-in-depth backstop against malformed writes
 *   - a typed accessor in src/db/collections.ts so callers always get
 *     `Collection<User>` rather than `Collection<Document>`
 *   - index declarations in `ensureIndexes()` covering hot read paths
 *
 * If you change a shape here, propagate the change to all three.
 *
 * Note on dates: Mongo stores Date as BSON `Date` natively. We always
 * write `new Date()` from the API, never ISO strings — that keeps
 * range queries cheap and avoids timezone confusion.
 */

import type { ObjectId } from "mongodb";
import type { ClaimKind, ClaimStatus } from "@espace-devhub/shared/goal-specs";

// ─── orgs ────────────────────────────────────────────────────────────

export interface OrgSettings {
  /**
   * 0 = Sunday, 1 = Monday, … 4 = Thursday. Drives weekly snapshot
   * windowing. Defaults to 0 (Sunday) — week starts Sunday and the
   * dashboard rolls over Thursday EOD per the existing app contract.
   */
  weekStart: 0 | 1 | 2 | 3 | 4 | 5 | 6;
  /**
   * Optional cycle definition pre-Zoho. Once Zoho lands, this gets
   * superseded by `performance_cycles` rows.
   */
  performanceCycle?: {
    startMonth: number; // 1-12
    lengthMonths: number;
  };
}

/**
 * One-shot signup code an admin distributes to people who should be
 * able to self-sign-up against this org. Embedded as an array on the
 * org doc so a single Mongo read during signup gets both org +
 * matching code.
 *
 * Codes are globally unique (enforced at insert by the admin
 * controller). Disabling a code keeps it on the document for
 * audit-log readability — we never hard-delete used codes.
 */
export interface SignupCode {
  /** The plain-text code users type. Indexed via the parent doc. */
  code: string;
  createdAt: Date;
  createdBy: ObjectId;
  /** ISO ms. null = never expires (admin's responsibility). */
  expiresAt: Date | null;
  /** Set to a Date when admin revokes the code. Null = still active. */
  disabledAt: Date | null;
  /** Convenience counter — bumped every successful signup. */
  usedCount: number;
}

export interface Org {
  _id: ObjectId;
  slug: string; // url-safe id, e.g. "default"
  name: string;
  settings: OrgSettings;
  /**
   * Active + retired signup codes. Optional/nullable for migration
   * compatibility with pre-signup orgs; readers default to [].
   */
  signupCodes?: SignupCode[] | null;
  createdAt: Date;
  updatedAt: Date;
}

// ─── users ───────────────────────────────────────────────────────────

/**
 * Role ids. `dev` was added in the capability-model migration to
 * replace the generic `member` role for engineers. `member` remains
 * in this union for backward-compat with pre-migration rows; the
 * boot-time migration converts members → devs.
 */
export type UserRole =
  | "admin"
  | "dev"
  | "qa"
  | "manager"
  | "hr"
  | "po"
  | "member";

export const ALL_USER_ROLES: readonly UserRole[] = [
  "admin",
  "dev",
  "qa",
  "manager",
  "hr",
  "po",
  "member",
] as const;

/**
 * `pending_email` is the self-signup status: password set, dev access
 * granted, but the emailed verification link not opened yet. Login
 * works; the session's `emailVerified=false` keeps every route except
 * me / logout / resend-verification closed.
 *
 * `pending_admin` is RETIRED (account approval was removed, 2026-11).
 * Kept only so old rows validate; a boot migration promotes any to
 * `active` and nothing assigns it.
 */
export type UserStatus =
  | "invited"
  | "pending_admin"
  | "pending_email"
  | "active"
  | "disabled";

export const ALL_USER_STATUSES: readonly UserStatus[] = [
  "invited",
  "pending_admin",
  "pending_email",
  "active",
  "disabled",
] as const;

export interface User {
  _id: ObjectId;
  orgId: ObjectId;
  email: string; // ALWAYS lowercase
  /**
   * Argon2id hash. `null` while the user is in `invited` state — they
   * haven't set a password yet. Becomes a string on first password set.
   */
  passwordHash: string | null;
  /**
   * @deprecated Pre-capability-model field. Kept on the user doc for
   * one release as a backward-compatibility shim: readers fall back
   * to `[role]` when `roles` is missing. Boot-time migration writes
   * `roles` for every existing row; new user-creation paths write
   * both `roles` and `role` (the latter is `roles[0]`) until this
   * field is removed in a follow-up.
   *
   * Session resolution + audit log use the FIRST element of the
   * effective roles list as the "primary role" (session.role,
   * audit.actorRole).
   */
  role: UserRole;
  /**
   * Capability-model roles. A user can hold multiple — the
   * orchestrator unions their granted capabilities to decide which
   * hubs they can enter. Optional in the schema for migration
   * compatibility; readers should call `effectiveRoles(u)` which
   * falls back to `[u.role]` when this is missing or empty.
   */
  roles?: UserRole[] | null;
  status: UserStatus;

  /**
   * TOTP secret, envelope-encrypted at rest. `null` until the user
   * completes 2FA enrolment.
   */
  totpSecret: string | null;
  totpEnrolledAt: Date | null;
  /**
   * Single-use 2FA backup codes — keyed hashes only (see
   * modules/auth/backup-codes.ts), each with the time it was spent.
   * Optional: missing/null on rows that enrolled before backup codes
   * existed, and cleared by every 2FA reset / disable path.
   */
  totpBackupCodes?: { hash: string; usedAt: Date | null }[] | null;
  totpBackupCodesGeneratedAt?: Date | null;
  /**
   * Self-service "move to a new phone": a NEW secret waiting for its
   * first code (see modules/auth/totp-reenrol.ts). Envelope-encrypted
   * like `totpSecret`; the live secret keeps working until confirm.
   * Ignored once `totpPendingExpiresAt` has passed.
   */
  totpPendingSecret?: string | null;
  totpPendingExpiresAt?: Date | null;

  // ─ Zoho-fed fields. All nullable until the M9 Zoho integration lands.
  zohoEmployeeId: string | null;
  managerId: ObjectId | null;
  level: string | null;
  hireDate: Date | null;

  displayName: string;

  // ─ tracking
  createdAt: Date;
  updatedAt: Date;
  invitedBy: ObjectId | null;
  invitedAt: Date | null;
  lastLoginAt: Date | null;
  /**
   * Reset to 0 after a successful login. Used to gate the lockout
   * mechanism in the auth module (M2.3). Living on the user doc keeps
   * the throttle resilient to session loss.
   */
  failedLoginAttempts: number;
  lockedUntil: Date | null;

  // ─ hubs (M10.1). Both fields are optional on existing rows; readers
  //   apply the DEFAULT_HUB_ID fallback so pre-M10 users keep working.
  //   New user-creation paths (admin-create, invite-accept) populate
  //   them explicitly. M-OB updates them when the user picks a hub.
  /**
   * Hub ids this user is allowed to access. Drives the hub-switcher
   * in the header + the hub-route guard. Empty array would lock the
   * user out of every hub; readers default to [DEFAULT_HUB_ID].
   */
  allowedHubs?: string[] | null;
  /**
   * Default landing hub when the user hits `/`. Must be a member of
   * `allowedHubs`. Defaults to DEFAULT_HUB_ID when missing.
   */
  primaryHub?: string | null;

  // ─ onboarding (M-OB). Profile fields the user fills in once after
  //   first authenticated load. The form resolves `department` →
  //   hub via the shared registry's departments map and updates
  //   `allowedHubs` / `primaryHub` server-side.
  /**
   * Set when the onboarding form is submitted. Null/missing means
   * the user hasn't onboarded yet — AuthGuard traps them at
   * /onboarding regardless of which URL they typed.
   */
  onboardingCompletedAt?: Date | null;
  /**
   * Set when a self-signup clicks the emailed verification link
   * (status `pending_email` → `active`). Null for unverified
   * self-signups; missing on invited / pre-existing users, whose
   * ownership was proven by the invite link.
   */
  emailVerifiedAt?: Date | null;
  /**
   * Free-text employee identifier the user types in onboarding.
   * Distinct from `zohoEmployeeId` (canonical, set by Zoho sync in
   * M9) — this is the informal pre-Zoho value.
   */
  employeeId?: string | null;
  /**
   * Department label the user picked. Drives hub assignment at
   * onboarding submit time. Zoho will overwrite once it lands.
   */
  department?: string | null;

  /**
   * C7: synced user preferences — small, additive, self-service
   * (the user edits these about themselves via PATCH /auth/me).
   * Readers apply defaults so pre-C7 rows (missing/null) keep working.
   *   aiProvider     — retired, may linger on older rows; never read
   *   lastReviewDate — ISO date of the user's last formal review,
   *                    driving the "Since review" date-range preset.
   *                    "" / absent = unset.
   * Device-local prefs (last-seen marker, active hub pick) deliberately
   * stay in the browser — they're per-device by design.
   */
  prefs?: { aiProvider?: string; lastReviewDate?: string } | null;

  /**
   * Companion-app registration. When set, the Vercel catch-all
   * (apps/web/src/pages/api/v1/[...path].ts) PROXIES every /api/v1/*
   * call for this user to `hostname` instead of running the bundled
   * Express app. Used by Crealogix-engagement users whose backend
   * runs on their own laptop because Vercel can't reach private
   * upstreams like git.bcn.crealogix.net.
   *
   *   hostname        Public DNS the companion-side tunnel exposes
   *                   the local Express server at (e.g.
   *                   "user-42.cf-tunnel.com"). HTTPS implicit.
   *   registeredAt    First time the companion announced itself.
   *   lastSeenAt      Last successful heartbeat. The catch-all
   *                   refuses to proxy to a stale registration
   *                   (older than COMPANION_STALE_AFTER_MS); falls
   *                   back to the bundled API in that case.
   *
   * Optional/nullable on existing rows — backward-compatible with
   * users created before this field shipped.
   */
  companionTunnel?: {
    hostname: string;
    registeredAt: Date;
    lastSeenAt: Date;
  } | null;

  /**
   * Engagement assignment — which client/project this dev's
   * integration credentials resolve to. Each value maps to an
   * `<UPPERCASE>_*` env-var prefix that holds the engagement's
   * OAuth secret, Jira URL, Jenkins creds, etc. (see
   * `apps/api/src/lib/engagement-config.ts`).
   *
   * Optional / nullable on existing rows for backward-compat —
   * readers default to "espace" when missing. Admin can flip a
   * user's engagement via PATCH /api/v1/admin/users/:id.
   *
   * Today's allowed values: "espace" | "crealogix". Adding more
   * engagements later means adding the enum value here, the
   * env-var prefix set, and the route + admin-UI list.
   */
  engagement?: Engagement | null;
}

/**
 * Engagement enum — keep in sync with the env-var prefix set in
 * `apps/api/src/lib/engagement-config.ts` and with the dropdown
 * options in the admin user editor.
 */
export type Engagement = "espace" | "crealogix";

export const ALL_ENGAGEMENTS: readonly Engagement[] = [
  "espace",
  "crealogix",
] as const;

export const DEFAULT_ENGAGEMENT: Engagement = "espace";

// ─── sessions ────────────────────────────────────────────────────────

export interface Session {
  /**
   * Cryptographically random hex string (32 bytes → 64 chars). NOT an
   * ObjectId — sessions need to look opaque + uniform when shipped in
   * a Set-Cookie header.
   */
  _id: string;
  userId: ObjectId;
  orgId: ObjectId;
  /** Snapshot of the user's PRIMARY role at login time — display /
   *  audit only (audit.actorRole). NOT used for authorization; see
   *  `roles` below and requireRole's doc comment for why. */
  role: UserRole;
  /**
   * Snapshot of the user's FULL effective roles at login time (or at
   * their last role-changing edit — see syncSessionRolesForUser).
   * This is what requireRole() actually checks. Optional for
   * backward-compat with sessions minted before this field existed;
   * requireRole falls back to `[role]` when absent.
   */
  roles?: UserRole[] | null;
  createdAt: Date;
  expiresAt: Date;
  lastSeenAt: Date;
  ip: string | null;
  userAgent: string | null;
  /** Whether the second factor was satisfied this session. */
  totpVerified: boolean;
  /**
   * Whether the user had a TOTP secret on record AT SESSION MINT TIME.
   * Set to `true` for sessions minted from an already-enrolled user,
   * `false` for fresh users without enrolment yet. Toggled to `true`
   * when the user completes `/auth/totp/verify-enrolment`.
   *
   * Optional on the type for backward-compat with sessions minted
   * before this field existed — the auth middleware falls back to a
   * one-shot user-lookup + session-backfill when undefined. New
   * `mintSession` calls always write it.
   */
  totpEnrolled?: boolean;
  /**
   * `false` while the user is `pending_email` — requireAuth then only
   * admits routes that opt out. `undefined` (legacy sessions) counts
   * as verified. Flipped for every session of the user on verify.
   */
  emailVerified?: boolean;
  /**
   * When this session cleared login step 2 with a BACKUP code (null /
   * absent for an authenticator code). Lets the lost-phone path start
   * a re-enrolment within a short window without spending a second
   * backup code — see BACKUP_CODE_SESSION_WINDOW_MS.
   */
  verifiedWithBackupCodeAt?: Date | null;
}

// ─── goals (L1 / L2 tree) ────────────────────────────────────────────

/**
 * Schema v2 — matches the localStorage shape in
 * apps/web/src/features/goals/goals-store.js. Stays embedded (l1s →
 * l2s) because the tree is read-mostly and bounded (~5-30 L1s per
 * user), and embedding gives a single round-trip read for every
 * dashboard render.
 *
 * `id` on each L1/L2 is a stable client-side identifier (the original
 * `g-...` uid pattern). We DO NOT use ObjectId for these — they're
 * referenced from goal_specs / goal_context / goal_inputs where
 * stability matters more than DB primacy.
 */

export const GOALS_SCHEMA_VERSION = 2;

export type GoalPriority = "" | "low" | "medium" | "high";
export const ALL_GOAL_PRIORITIES: readonly GoalPriority[] = [
  "",
  "low",
  "medium",
  "high",
];

/**
 * Category vocabulary stays free-form by design — Zoho People imports
 * arbitrary tags. We don't enforce an enum at the DB layer; the UI
 * shows the canonical list (delivery / quality / people / innovation
 * / operations / other) but accepts any string.
 */

export interface GoalL2 {
  id: string;
  code: string; // e.g. "R-L0-3-PSCS-L1-06" from Zoho
  title: string;
  description: string;
  rubric: string;
  weightage: number; // 0-100, weight within parent L1
  priority: GoalPriority;
  /** ISO date YYYY-MM-DD (string, not Date — matches existing shape). */
  startDate: string;
  dueDate: string;
  category: string;
}

export interface GoalL1 {
  id: string;
  code: string;
  title: string;
  description: string;
  rubric: string;
  weightage: number; // 0-100, summed across L1s should equal 100
  category: string;
  l2s: GoalL2[];
}

export interface GoalTree {
  _id: ObjectId;
  orgId: ObjectId;
  userId: ObjectId;
  schemaVersion: typeof GOALS_SCHEMA_VERSION;
  l1s: GoalL1[];
  /**
   * FK to performance_cycles, nullable until M9 (Zoho integration)
   * lands. One goal tree per (user, cycle) — for v1 we treat the
   * cycle as implicit and store a single tree per user.
   */
  cycleId: ObjectId | null;
  updatedAt: Date;
}

// ─── goal specs (AI classifier output) ───────────────────────────────

/**
 * Wraps a ValidatedSpec (from the classifier) with org/user scoping
 * and provenance. The `spec` blob keeps the same shape as the
 * frontend's specs-store so the existing UI consumes API-fetched
 * specs without changes.
 */
export interface GoalSpecRecord {
  _id: ObjectId;
  orgId: ObjectId;
  userId: ObjectId;
  /** Stable goal id (matches GoalL1.id or GoalL2.id). */
  goalId: string;
  /** The validated spec object — see @espace-devhub/shared/goal-specs.
   *  Stored as a permissive `object` in Mongo; full Zod validation
   *  happens at the route layer. */
  spec: Record<string, unknown>;
  generatedAt: Date;
  /** Free-form provenance tag, e.g. "claude-sonnet-5@2026-05".
   *  Lets us re-classify when the model upgrades. */
  classifierVersion: string | null;
}

// ─── goal context (user answers to spec.context.questions) ───────────

/**
 * Per-goal answer map. The frontend stores the keys as questionIds
 * pointing at strings, string[]s, numbers, or booleans. We store the
 * map opaquely — schema validation happens at the route layer where
 * we know the spec's expected question shape.
 */
export type ContextAnswer = string | number | boolean | string[] | null;

export interface GoalContextDoc {
  _id: ObjectId;
  orgId: ObjectId;
  userId: ObjectId;
  goalId: string;
  answers: Record<string, ContextAnswer>;
  updatedAt: Date;
}

// ─── goal locks (settle-locks: "this period is finalised") ───────────

/**
 * One document per (orgId, userId): the user's settle-locks as a flat
 * array of `"<goalId>::<windowKey>"` keys. Server-persisted because the
 * cadence-consistency cap on displayed tiers reads these — device-local
 * locks made the same goal show different tiers per device.
 */
export interface GoalLocksDoc {
  _id: ObjectId;
  orgId: ObjectId;
  userId: ObjectId;
  keys: string[];
  updatedAt: Date;
}

// ─── goal cycle archives (frozen prior-year trees) ───────────────────

/**
 * A frozen copy of a goal tree, taken automatically when a replace
 * import is about to overwrite it. This is what makes January 1 a
 * rollover instead of a data-loss event: the replace used to $set the
 * one-and-only tree, and every spec/input/verdict/snapshot keyed to the
 * old goal ids became unreferenceable garbage — the id→title/structure
 * mapping was gone. The archive preserves that mapping, so historical
 * rows (which are never deleted) stay interpretable, and the review
 * packet (review_packets) preserves the year's final document.
 *
 * Append-only; the active tree stays in `goals`. Full cycle-keying of
 * every store + a cycle switcher is the rest of F2 (#227).
 */
/** One goal's outcome as it stood the moment the cycle was archived —
 *  manager verdict first (it's the review of record), else the latest
 *  whole-goal AI tier. "Last year's review" must not depend on verdict
 *  rows that a later cycle's grading traffic can overwrite or expire
 *  (goal_tier_verdicts carries a 180-day TTL). */
export interface GoalCycleReportRow {
  tier: GoalTier;
  /** Who decided: the manager's grade or the AI grader. */
  source: "manager" | "ai";
  gradedAt: Date;
  /** Manager's rationale when source is "manager"; null for AI rows. */
  note: string | null;
}

export interface GoalCycleArchive {
  _id: ObjectId;
  orgId: ObjectId;
  userId: ObjectId;
  /** Human label, e.g. "Archived Aug 28, 2026 · 6 L1 · 23 L2". */
  label: string;
  tree: { l1s: GoalL1[] };
  /**
   * F2 v2 — the frozen report card: goalId → outcome at archive time.
   * Optional: v1 archives predate it and simply render without tiers.
   * Goals never graded are absent, which is itself information ("this
   * goal ended the cycle ungraded").
   */
  report?: Record<string, GoalCycleReportRow>;
  l1Count: number;
  l2Count: number;
  archivedAt: Date;
}

// ─── review packets (submitted evidence documents) ───────────────────

/** One compact per-goal row frozen into a packet — what the manager's
 *  board renders without re-deriving anything. */
export interface ReviewPacketGoalRow {
  goalId: string;
  title: string;
  l1Title: string;
  /** The DISPLAYED tier at submit time (capped / manager / numeric). */
  tier: string | null;
  /** Headline reading, e.g. "41 merged PRs". */
  reading: string | null;
  statusLabel: string | null;
}

/** How a v2 packet renders on the web. */
export type PacketTemplate = "scorecard" | "journey" | "deck" | "dossier";

export type PacketTier = "not_achieved" | "achieved" | "over_achieved" | "role_model";

/** One ladder: the text of each of the four levels (null = unset). */
export interface PacketTierLadder {
  notAchieved: string | null;
  achieved: string | null;
  overAchieved: string | null;
  roleModel: string | null;
}

export interface PacketGoalWindow {
  key: string;
  label: string;
  /**
   * Window state vocabulary: "filled" | "settled" | "owed" | "current" |
   * "future" | "before" (older aliases are tolerated by the web classifier).
   */
  state: string;
  verdict?: PacketTier | null;
}

export interface PacketGoalEvidence {
  at: string;
  text: string;
  link?: string | null;
}

export interface PacketGoal {
  id: string;
  title: string;
  kind: string;
  cadence?: string | null;
  target?: string | number | null;
  reading?: string | null;
  statusLabel?: string | null;
  statusReason?: string | null;
  /** The shared status key behind `statusLabel`. Absent on older packets. */
  status?: string | null;
  /** How far the goal is from its target, apart from whether it is logged. */
  targetResult?: { label: string; tone: string; line: string | null } | null;
  tiers?: PacketTierLadder | null;
  cadenceTiers?: PacketTierLadder | null;
  verdict?: {
    tier: PacketTier;
    reasoning: string;
    lowConfidence: boolean;
    gradedAt: string | null;
  } | null;
  managerVerdict?: {
    tier: PacketTier;
    note: string | null;
    gradedAt: string | null;
  } | null;
  windows: PacketGoalWindow[];
  evidence: PacketGoalEvidence[];
}

export interface PacketObjective {
  id: string;
  title: string;
  weight: number | null;
  reading?: string | null;
  goals: PacketGoal[];
}

/** The structured v2 packet — what the web templates render. Shape is
 *  enforced by zod at submit (modules/review-packets/packet-body.ts),
 *  not by the Mongo validator. */
export interface ReviewPacketPayload {
  range: { label: string; start: string | null; end: string | null };
  cycleKey: string | null;
  submitter: {
    displayName: string | null;
    level: string | null;
    department: string | null;
  };
  objectives: PacketObjective[];
  untracked: { id: string; title: string; l1Title: string }[];
  /** What the person wrote about the period, and the work they starred. */
  summary?: string | null;
  starred?: { ref: string; title: string; date: string; impact: string }[];
  totals: {
    goals: number;
    tracked: number;
    byTier: {
      notAchieved: number;
      achieved: number;
      overAchieved: number;
      roleModel: number;
    };
  };
}

/**
 * An immutable, timestamped freeze of the evidence document at the
 * moment the dev clicked "Submit for review" — the artifact BOTH sides
 * of the review argue from. Closes the export dead end: before this,
 * the compiled document only ever existed as a file download on the
 * dev's laptop and no record existed of what was reviewed, when, or
 * against which readings. New submits insert new versions (append-only);
 * the manager reads the latest.
 *
 * v1 rows (no `version`) carry `narrative` + `markdown`. v2 rows carry
 * `template` + `payload`, may omit `markdown`, and never carry
 * `narrative`. Both carry the flat `goals` rows (derived from the
 * payload on v2) so list views read either version the same way.
 */
export interface ReviewPacket {
  _id: ObjectId;
  orgId: ObjectId;
  /** The dev who submitted. */
  userId: ObjectId;
  /** Their manager at submit time (null = submitted without one). */
  managerId: ObjectId | null;
  submittedAt: Date;
  /** Absent on v1 rows. */
  version?: 1 | 2;
  template?: PacketTemplate;
  payload?: ReviewPacketPayload;
  level: string;
  rangeLabel: string;
  narrative?: string;
  /** The full rendered markdown — the frozen document itself. */
  markdown?: string;
  goals: ReviewPacketGoalRow[];
  goalCount: number;
  starredCount?: number;
}

// ─── goal inputs (manual time-series entries) ────────────────────────

/**
 * Append-only time series, one document per entry. Lets us range-query
 * by ts cheaply and supports unbounded history (the localStorage
 * version's `{[goalId]: entries[]}` shape didn't scale).
 *
 * `value` is polymorphic — different manual widgets store different
 * primitive shapes (number for Counter, string for Free-text, object
 * map for Milestone). The route layer normalises before insert.
 */
export type GoalInputValue =
  | number
  | string
  | boolean
  | string[]
  | Record<string, unknown>;

/**
 * `github` rows are written by the server only (modules/github-links sync)
 * when an eSpace-created issue is closed as completed. The client append
 * route never accepts it — a browser cannot claim a period was closed on
 * GitHub.
 */
/** `mcp` = logged by an AI assistant through the MCP endpoint. */
export type GoalInputSource = "manual" | "auto" | "github" | "mcp";
export const ALL_GOAL_INPUT_SOURCES: readonly GoalInputSource[] = [
  "manual",
  "auto",
  "github",
  "mcp",
];

export interface GoalInputEntry {
  _id: ObjectId;
  orgId: ObjectId;
  userId: ObjectId;
  goalId: string;
  ts: Date;
  value: GoalInputValue;
  note: string | null;
  source: GoalInputSource;
  /**
   * Server time the row was written. `ts` is the time the entry is FOR (a
   * back-fill sets it to the window midpoint), so this is the only honest
   * "when was it submitted" — shared-goal analytics key lateness on it.
   * Absent on rows written before it existed.
   */
  createdAt?: Date;
}

// ─── snapshots (weekly frozen metrics + per-goal readings) ───────────

/**
 * One snapshot per (orgId, userId, week). Captured Thursday EOD by
 * the auto-snapshotter, optionally re-captured manually with a note.
 *
 * "Manual wins over auto" precedence is enforced by the controller:
 * when `capturedBy === "manual"` exists for a given week, an
 * incoming `capturedBy === "auto"` for the same week is silently
 * ignored. The frontend's saveSnapshot() applies the same rule
 * locally; the server-side check protects against direct API writes.
 *
 * goalReadings is intentionally embedded — every dashboard render
 * reads "snapshot + readings" together, splitting them would force
 * a $lookup join. Inner keys are goalIds and the values match the
 * GoalReading shape below.
 */

export type SnapshotCapturedBy = "auto" | "manual";
export const ALL_SNAPSHOT_CAPTURED_BY: readonly SnapshotCapturedBy[] = [
  "auto",
  "manual",
];

export interface GoalReading {
  /** "weekly" | "monthly" | "quarterly" | … — matches MANUAL_CADENCES. */
  cadence: string;
  /** Bucket id like "W16-2026" / "2026-04" / "2026-Q2". */
  cadenceWindow: string;
  /** What this week added to the cumulative. */
  weekContribution: number | null;
  /** Running total within the cadenceWindow. */
  cumulative: number | null;
  /** Target snapshot at capture time (null if the goal has no target). */
  target: { op: string; value: number } | null;
  /** Sticky for >= goals, recompute for <=. */
  windowMet: boolean | null;
  /** For cumulative goals — are we on pace? */
  onPace: boolean | null;
  /** Unit of `cumulative` where the kind alone doesn't say it (lead time: "min"). */
  unit?: string;
}

export interface Snapshot {
  _id: ObjectId;
  orgId: ObjectId;
  userId: ObjectId;
  /** Sun-anchored week label, e.g. "W16-2026". */
  week: string;
  capturedAt: Date;
  capturedBy: SnapshotCapturedBy;

  // Headline metrics — v1 fields, still authoritative.
  merged: number;
  reviews: number;
  turnaround: number;
  linkage: number;
  rounds: number;
  note: string;

  goalReadings: Record<string, GoalReading>;

  /** True when one or more integration sources were unavailable. */
  partial: boolean;
  /** Names of missing sources, e.g. ["github", "jira"]. */
  gaps: string[];
}

// ─── grading verdicts (PR rubric grade cache) ────────────────────────

/**
 * Cache of AI-graded PR verdicts, keyed by (prId, rubricHash). Same
 * goal as the localStorage version: never re-grade an unchanged PR
 * against an unchanged rubric.
 *
 * The key insight: this is a cache, not a record. The 180-day TTL on
 * `gradedAt` lets Mongo evict stale entries automatically — when a
 * user comes back to a year-old PR they'll just re-grade it (cost:
 * one Claude call). M-later raises the TTL once we observe real
 * usage.
 */

export interface GradingVerdictBody {
  pass: boolean;
  reasoning: string;
  violations: string[];
}

export interface GradingVerdict {
  _id: ObjectId;
  orgId: ObjectId;
  userId: ObjectId;
  /** PR identifier — string for cross-provider safety (GitHub uses
   *  numbers, GitLab uses iid+project, future ones who knows). */
  prId: string;
  rubricHash: string;
  verdict: GradingVerdictBody;
  gradedAt: Date;
  /** Echoed for ops / debugging / "this verdict is stale" UX. */
  model: string | null;
  provider: string | null;
}

export type GoalTier =
  | "not_achieved"
  | "achieved"
  | "over_achieved"
  | "role_model";

export interface GoalTierVerdictBody {
  tier: GoalTier;
  reasoning: string;
  confidence: "high" | "medium" | "low";
}

/**
 * The whole-goal verdict's `periodKey` — grading pooled across every
 * submitted period, same as the tier system has always worked. A per-window
 * verdict (Q1 graded on its own) uses that window's real periodKey instead.
 */
export const WHOLE_GOAL_TIER_KEY = "__goal__";

/**
 * Durable cache of a goal's AI achievement-tier verdict, keyed per goal (or
 * per goal PER CADENCE WINDOW) by a `tierHash` of the graded inputs. One row
 * per (orgId, userId, goalId, periodKey) — a data change bumps the hash and
 * the row is upserted. 180-day TTL on `gradedAt`. See
 * db/schemas/goal-tier-verdicts.schema.ts for the periodKey convention.
 */
export interface GoalTierVerdict {
  _id: ObjectId;
  orgId: ObjectId;
  userId: ObjectId;
  goalId: string;
  periodKey: string;
  tierHash: string;
  verdict: GoalTierVerdictBody;
  gradedAt: Date;
  model: string | null;
  provider: string | null;
}

// ─── notifications (in-app inbox) ────────────────────────────────────

export type NotificationKind =
  | "manager_graded"
  | "goal_submitted"
  | "goal_approved"
  | "goal_changes_requested"
  | "user_pending_approval"
  | "review_packet_submitted"
  // F4 scheduler kinds — written by src/scheduler/jobs.ts, never by a
  // request handler. createdBy is always null (system events).
  | "goal_due_soon"
  | "goal_overdue"
  | "goal_stale"
  | "approval_waiting"
  // F6 — a manager changed the grading criteria governing one of the
  // recipient's goals. The affected engineer must not discover new
  // criteria at grading time.
  | "tier_policy_updated"
  // Shared (assigned) goals — see modules/assigned-goals.
  | "assigned_goal_assigned"
  | "assigned_goal_shared"
  | "assigned_goal_updated"
  | "assigned_goal_due_soon"
  | "assigned_goal_overdue"
  | "assigned_goal_period_report"
  // An admin moved the recipient to a new manager (sent to the report and
  // to the incoming manager) — see modules/admin.
  | "manager_changed"
  // Scheduler: the recipient's BYO approval queue has an item waiting
  // more than 3 days (manager queue, or the admins' no-manager queue).
  | "approval_queue_stale"
  // A report acknowledged a manager grade with "I disagree" — sent to the
  // manager who set the grade (see notifyVerdictDisputed).
  | "verdict_disputed"
  // Claims about an automatic goal (modules/goal-claims): one waits for the
  // manager; the manager confirmed or declined it.
  | "claim_submitted"
  | "claim_decided"
  // GitHub links (modules/github-links): a manager asked the assignees of
  // a shared goal to publish it as issues; an assignee did; a linked issue
  // was closed on GitHub and logged as the period's reading.
  | "github_publish_requested"
  | "github_issues_published"
  | "github_issue_closed";

export const ALL_NOTIFICATION_KINDS: readonly NotificationKind[] = [
  "manager_graded",
  "goal_submitted",
  "goal_approved",
  "goal_changes_requested",
  "user_pending_approval",
  "review_packet_submitted",
  "goal_due_soon",
  "goal_overdue",
  "goal_stale",
  "approval_waiting",
  "tier_policy_updated",
  "assigned_goal_assigned",
  "assigned_goal_shared",
  "assigned_goal_updated",
  "assigned_goal_due_soon",
  "assigned_goal_overdue",
  "assigned_goal_period_report",
  "manager_changed",
  "approval_queue_stale",
  "verdict_disputed",
  "claim_submitted",
  "claim_decided",
  "github_publish_requested",
  "github_issues_published",
  "github_issue_closed",
] as const;

// ─── assigned (shared) goals ─────────────────────────────────────────

export type AssignedGoalStatus = "active" | "archived";

/**
 * A goal a manager authors once and shares: ASSIGNEES fill it (it shows in
 * their own goal tree as a read-only `asg_<id>` L2, merged in at read time —
 * never written into their `goals` doc), VIEWERS only read the analytics.
 * Assignees' entries live in their own `goal_inputs` under that id.
 */
export interface AssignedGoal {
  _id: ObjectId;
  orgId: ObjectId;
  createdBy: ObjectId;
  createdByName: string;
  code: string;
  title: string;
  description: string;
  /** A validated COMPOSED spec, stored without goalId (injected per read). */
  spec: Record<string, unknown>;
  assigneeIds: ObjectId[];
  viewerIds: ObjectId[];
  /** Hours after a period's deadline before a submission counts as late. */
  graceHours: number;
  /**
   * IANA zone deadlines are read in ("end of the due day" is local
   * midnight here, not UTC). Absent on early rows → "Africa/Cairo".
   */
  timeZone?: string;
  status: AssignedGoalStatus;
  archivedAt: Date | null;
  /** Bumped on a structural plan change (cadence / cycle / period count). */
  specRevision: number;
  /**
   * The creator asked assignees to publish this goal's periods as GitHub
   * issues (modules/github-links). `repo` is a suggestion the assignee's
   * publish dialog prefills; the assignee publishes with their OWN token.
   * Absent / null until requested.
   */
  github?: AssignedGoalGithubRequest | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface AssignedGoalGithubRequest {
  /** "owner/name", lower-case, or null when the creator left it open. */
  repo: string | null;
  requestedAt: Date;
  requestedBy: ObjectId;
}

// ─── github links (an eSpace tracker period ↔ a GitHub issue) ────────

/**
 * One row per (user, goal, period) that was published to GitHub as an
 * issue. The row is CLAIMED before the GitHub call (status `pending`,
 * unique `idempotencyKey`) so a retry, a double-click, or a crash between
 * "issue created" and "row finalised" can never create a second issue:
 * recovery lists the repo's `espace` issues, parses the marker in each
 * body (shared/github-links) and adopts the match.
 *
 * `userId` is the token owner AND the row owner. On a shared goal every
 * assignee has their own row for the same `goalId`.
 *
 * Ownership rule: GitHub owns `state` (read-only here, refreshed by sync);
 * eSpace owns everything else. Nothing here is ever pushed back to GitHub
 * except the one issue creation and, later, explicit comments.
 */
export type GithubLinkStatus = "pending" | "linked" | "failed" | "unlinked";

export interface GithubLinkedPr {
  repo: string;
  number: number;
  /** GitHub's numeric PR id — stable across renames, used for evidence ids. */
  prId: number;
  url: string;
  title: string;
  state: "open" | "closed" | "merged";
  mergedAt: Date | null;
  author: string | null;
}

export interface GithubLinkComment {
  commentId: number;
  author: string;
  /** Capped at 2000 chars on write. */
  body: string;
  createdAt: Date;
  url: string;
}

export interface GithubLinkState {
  issueState: "open" | "closed" | "missing";
  /** GitHub's `state_reason`: "completed" | "not_planned" | "reopened" | null. */
  stateReason: string | null;
  closedAt: Date | null;
  updatedAt: Date | null;
  title: string;
  tasks: { done: number; total: number };
  labels: string[];
  assignees: string[];
  commentsCount: number;
  /** ≤ 10, from the issue timeline (Phase 3). */
  linkedPrs: GithubLinkedPr[];
  /** ≤ 20 newest developer replies; eSpace's own posts are filtered out (Phase 3). */
  comments: GithubLinkComment[];
}

export type GithubLinkPostKind = "manager_note" | "tier_verdict";

export interface GithubLinkPost {
  kind: GithubLinkPostKind;
  /** The note / verdict-event id the comment was composed from. */
  sourceId: string;
  commentId: number;
  postedAt: Date;
  postedBy: ObjectId;
}

export interface GithubLink {
  _id: ObjectId;
  orgId: ObjectId;
  /** Token owner = row owner (the assignee on a shared goal). */
  userId: ObjectId;
  /** Own L2 id, or `asg_<hex>` for a shared goal. */
  goalId: string;
  assignedGoalId: ObjectId | null;
  /** Positional period index — what resolvePeriodContent keys on. */
  periodIndex: number;
  /** Cadence key at publish time; null for a single-window plan. */
  periodKey: string | null;
  periodLabel: string;
  /** "owner/name", lower-case. */
  repo: string;
  /** sha256 hex of "v1|org|user|goal|periodIndex" — unique. */
  idempotencyKey: string;
  status: GithubLinkStatus;
  /** When the pending claim was taken; re-claimable after 10 minutes. */
  claimedAt: Date;
  issueNumber: number | null;
  issueId: number | null;
  issueNodeId: string | null;
  /** html_url from GitHub's own response — never from a client. */
  issueUrl: string | null;
  /** False when label creation was refused (no push access) but the issue exists. */
  labelsApplied: boolean;
  createdBy: ObjectId;
  createdAt: Date;
  lastSyncedAt: Date | null;
  lastSyncError: string | null;
  /** Consecutive failures; the scheduler skips a link at 3, a manual sync resets it. */
  syncFailures: number;
  state: GithubLinkState | null;
  /** The ONE goal_inputs row written when the issue closed as completed. */
  readingInputId: ObjectId | null;
  readingClosedAt: Date | null;
  posts: GithubLinkPost[];
  /** assigned goal's specRevision at publish time; null for own goals. */
  specRevision: number | null;
  /** The plan was re-keyed after publishing — the UI offers "Republish". */
  stale: boolean;
  unlinkedAt: Date | null;
}

// ─── scheduler stamps (job dedupe) ───────────────────────────────────

/**
 * One row per scheduler event that already fired — the idempotence
 * ledger for src/scheduler/jobs.ts. `key` encodes the event identity
 * (e.g. "due_soon:<userId>:<goalId>:<dueDate>"); a job claims the key
 * with a unique-index insert before acting, so a restarted process (or
 * an hourly re-tick) never re-notifies. A 120-day TTL on `at` keeps the
 * ledger bounded — and deliberately lets a STILL-overdue goal re-nudge
 * once a quarter instead of exactly once ever.
 */
export interface SchedulerStamp {
  _id: ObjectId;
  key: string;
  at: Date;
}

/**
 * One in-app notification for a recipient (`userId`). Written by
 * privileged actions (a manager grading a report, approving a BYO goal)
 * and read via GET /api/v1/notifications. `data` carries a small,
 * display-only payload (goalId, tier, actor name) so the client can
 * render + deep-link without extra joins. A 180-day TTL on `createdAt`
 * keeps the collection bounded — the inbox is a rolling feed, not an
 * archive.
 */
export interface Notification {
  _id: ObjectId;
  orgId: ObjectId;
  /** Recipient. */
  userId: ObjectId;
  kind: NotificationKind;
  title: string;
  body: string;
  data: Record<string, unknown> | null;
  createdAt: Date;
  /** Actor who triggered it (the manager), or null for system events. */
  createdBy: ObjectId | null;
  /** Set when the recipient marks it read; null while unread. */
  readAt: Date | null;
}

/**
 * Per-user notification preferences (hub-audit §3.4) — one row per user
 * in `notification_prefs`. Absent row = defaults (nothing muted, email
 * on). `muted` kinds are never written to the inbox at all; `email:
 * false` suppresses every email the app would send this user (weekly
 * digest, admin alerts). Security mail (password reset, invites) is not
 * a notification and ignores this.
 */
export interface NotificationPrefs {
  _id: ObjectId;
  orgId: ObjectId;
  userId: ObjectId;
  muted: NotificationKind[];
  email: boolean;
  updatedAt: Date;
}

// ─── manager goal verdicts (a manager's authoritative tier grade) ────

/**
 * A manager's hand-set achievement tier for one of their report's goals.
 * Unlike `goal_tier_verdicts` (a 180-day AI CACHE), this is a durable
 * RECORD: one current verdict per (orgId, subjectUserId, goalId),
 * upserted on re-grade. It OUTRANKS the AI verdict wherever a goal's tier
 * is shown — the dev's own badge and the manager's board both prefer it.
 */
export interface ManagerGoalVerdict {
  _id: ObjectId;
  orgId: ObjectId;
  /** The engineer being graded. */
  subjectUserId: ObjectId;
  goalId: string;
  tier: GoalTier;
  /** Manager's rationale shown to the report; may be empty. */
  note: string;
  /** The manager who set it. */
  gradedBy: ObjectId;
  /** Denormalised manager display name, so readers don't re-join users. */
  gradedByName: string;
  gradedAt: Date;
  updatedAt: Date;
  /**
   * The grading period this grade is for ("2026", or a finer "2026-Q1"
   * when the grading UI supplies one). Absent on legacy rows — read those
   * as the calendar year of `gradedAt` (see `verdictPeriodKey`).
   */
  periodKey?: string;
  /** The `manager_goal_verdict_events` row this projection mirrors. */
  eventId?: ObjectId | null;
  /** The report's acknowledgement of THIS grade; reset on every re-grade. */
  ack?: ManagerVerdictAck | null;
}

/** A report's "I've seen this" (and optional "I disagree") on a grade. */
export interface ManagerVerdictAck {
  at: Date;
  disagree: boolean;
  /** Only meaningful with `disagree`; may be empty. */
  note: string;
}

/**
 * Append-only grade log — one row per manager grade ever set, keyed by
 * (orgId, subjectUserId, goalId, periodKey). `manager_goal_verdicts` stays
 * the "current grade" projection every reader already uses; this is the
 * history behind it. A re-grade in the same period stamps `supersededAt`
 * on the previous row — rows are never rewritten or deleted otherwise
 * (`ack` is the one field a report may add to the grade they saw).
 */
export interface ManagerGoalVerdictEvent {
  _id: ObjectId;
  orgId: ObjectId;
  subjectUserId: ObjectId;
  goalId: string;
  periodKey: string;
  tier: GoalTier;
  note: string;
  gradedBy: ObjectId;
  gradedByName: string;
  gradedAt: Date;
  /** Set when a later grade for the same (subject, goal, period) lands. */
  supersededAt: Date | null;
  /** True for a row backfilled from a pre-history `manager_goal_verdicts` row. */
  legacy: boolean;
  ack: ManagerVerdictAck | null;
}

// ─── manager tier policies (a manager's authored criteria, by Goal Code) ──

/** The four-rung achievement-tier criteria text. Any rung may be unset. */
export interface TierCriteria {
  notAchieved: string | null;
  achieved: string | null;
  overAchieved: string | null;
  roleModel: string | null;
}

/**
 * A manager's durable, org-wide achievement-tier CRITERIA policy for a Goal
 * Code (currently `l1.code` or `l2.code`, free-text fields on a dev's own
 * goal tree — Zoho will supply these later). One row per (orgId, code); an
 * L2-code policy takes precedence over its parent L1's, per field — see
 * modules/tier-policies/controller.ts. Unlike `ManagerGoalVerdict` (a grade
 * for one dev's one goal), this sets the criteria TEXT itself and applies
 * to every dev whose goal shares the code.
 *
 * `finalTiers` (whole-goal ladder) and `cadenceTiers` (per-cadence-window
 * ladder) are independent — either may be null, and resolving one never
 * falls back to or is compared against the other.
 */
export interface GoalTierPolicy {
  _id: ObjectId;
  orgId: ObjectId;
  code: string;
  /**
   * F6 — the performance cycle this policy governs, "YYYY" (the calendar
   * year, matching the app's YTD windowing everywhere else; a richer
   * cycle entity from #227 can subdivide later without changing shape).
   * `null` / absent = a legacy row authored before scoping existed — it
   * applies to ANY cycle, but a cycle-scoped row for the same code
   * outranks it. Prevents the cross-year collision where 2026's criteria
   * silently grade 2027's goals.
   */
  cycleKey?: string | null;
  finalTiers: TierCriteria | null;
  cadenceTiers: TierCriteria | null;
  setBy: ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

// ─── evidence (user-starred review artifacts) ───────────────────────

/**
 * One row per artifact the user explicitly starred for their review
 * export. Per-user scoped; an artifact (PR / ticket) starred by user A
 * is invisible to user B even within the same org. Typical scale: 5–20
 * items per user per review cycle.
 *
 * `id` is the artifact's stable identifier — usually the upstream
 * provider's primary key prefixed with the kind:
 *   "mr-12345"     (GitHub PR / GitLab MR)
 *   "ticket-PROJ-42" (Jira ticket)
 *   "review-…"     (review comment cluster)
 * The unique (orgId, userId, id) index dedupes re-stars.
 */

export const ALL_EVIDENCE_KINDS = ["merged-pr", "ticket", "review"] as const;
export type EvidenceKind = (typeof ALL_EVIDENCE_KINDS)[number];

export interface EvidenceItem {
  _id: ObjectId;
  orgId: ObjectId;
  userId: ObjectId;
  /** Stable artifact id — see header doc for format. */
  id: string;
  kind: EvidenceKind;
  /** Display ref shown in the UI ("!456", "PROJ-42"). */
  ref: string;
  /** Human-readable title from the upstream artifact. */
  title: string;
  /** Display date string (already pre-formatted by the frontend). */
  date: string;
  /** Optional user-written impact note. Empty string when unused. */
  impact: string;
  /** Goals this work supports. Absent = not matched yet; [] = none of them. */
  goalIds?: string[];
  starredAt: Date;
}

// ─── guided progress (the step-by-step processes in chat) ────────────

export interface CompletionPlanAction {
  id: string;
  title: string;
  /** YYYY-MM-DD */
  due: string | null;
  doneAt: Date | null;
}

export interface CompletionPlanGoal {
  goalId: string;
  /** The tier the user wants to end on. */
  tier: GoalTier;
  actions: CompletionPlanAction[];
}

/**
 * One row per (orgId, userId). Whether a step is done is read from the
 * user's real goals, trackers, evidence and integrations; only what those
 * can't say is stored here.
 */
export interface GuidedProgress {
  _id: ObjectId;
  orgId: ObjectId;
  userId: ObjectId;
  /** Provider ids the user said they work with. */
  tools?: string[];
  /** "process:step" → when it was skipped. */
  skipped?: Record<string, Date>;
  /** The Goal Completion Plan. */
  plan?: { status: "draft" | "active"; goals: CompletionPlanGoal[] };
  updatedAt: Date;
}

// ─── agent_profiles (what the agent keeps for a person) ─────────────

export interface AgentMemory {
  id: string;
  /** In the person's own sense: "Prefers line charts". */
  text: string;
  at: Date;
}

export interface PinnedView {
  id: string;
  hub: string;
  place: "home" | "overview";
  title: string;
  lead?: string;
  /** The parts as they were asked for, never the numbers: those are filled in each time it opens. */
  blocks: Array<Record<string, unknown>>;
  createdAt: Date;
}

/** One row per (orgId, userId). */
export interface AgentProfile {
  _id: ObjectId;
  orgId: ObjectId;
  userId: ObjectId;
  memory?: AgentMemory[];
  views?: PinnedView[];
  /** False: Home never opens with what changed. */
  opening?: boolean;
  updatedAt: Date;
}

// ─── integrations (per-user provider tokens) ────────────────────────

/**
 * One row per (orgId, userId, providerId). The token bytes are
 * NEVER stored in the clear — `encryptedToken`, `encryptedApiToken`,
 * and `refreshToken` are envelope-encrypted via crypto-secret.ts
 * (AES-256-GCM, key derived from INTEGRATION_TOKEN_KEY).
 *
 * `email`, `endpointUrl`, `scopes`, the timestamps, and the error
 * fields are cleartext — they're either user-supplied identifiers
 * or operational metadata, not secrets.
 *
 * v1 envelope is the same one TOTP secrets use. M-later upgrades to
 * KMS-managed master + per-record DEK; the wire format `v1.<iv>.<tag>.<ct>`
 * is versioned so an upgrade is backward-compatible.
 *
 * Provider ids match the frontend's:
 *   "github" | "gitlab" | "jira" | "<future>"
 */

export const SUPPORTED_PROVIDER_IDS = [
  "github",
  "gitlab",
  "jira",
] as const;
export type ProviderId = (typeof SUPPORTED_PROVIDER_IDS)[number];

export interface Integration {
  _id: ObjectId;
  orgId: ObjectId;
  userId: ObjectId;
  providerId: string; // not narrowed to ProviderId — future providers ride along
  /** Display name shown in the UI ("GitHub Personal", "Self-hosted GitLab"). */
  label: string;
  /**
   * Envelope-encrypted access token. NULL when the provider doesn't
   * use one (Jira: just an apiToken, no accessToken).
   */
  encryptedToken: string | null;
  /** Envelope-encrypted API/PAT token (Jira pattern). */
  encryptedApiToken: string | null;
  /** Envelope-encrypted refresh token (OAuth providers). */
  refreshToken: string | null;
  /** Cleartext — the connected user's address on the provider. */
  email: string | null;
  /** Self-hosted GitLab / Jira instance base URL, when applicable. */
  endpointUrl: string | null;
  /** Granted scopes — provider-defined list of strings. */
  scopes: string[];
  connectedAt: Date;
  /** Token expiry, when known. Frontend uses this to nudge re-connect. */
  expiresAt: Date | null;
  lastUsedAt: Date | null;
  lastErrorAt: Date | null;
  /** Last error message — short, for the "Reconnect" banner. */
  lastError: string | null;

  // ─ Cleartext identity metadata. NOT secrets — the connected user's
  //   handle / display name / avatar / team on the provider. Surfaced
  //   in the header chip and used by api-clients that need the username
  //   (gitlab reviewRequests, github events). Persisted so a fresh
  //   device / cleared-localStorage reconstructs identity from the
  //   server instead of re-deriving it via a proxy round-trip.
  //
  //   All optional/nullable for backward-compat with rows created
  //   before these fields shipped — readers (toPublic) default to null.
  /** Provider username / handle (e.g. GitHub login, GitLab username). */
  username?: string | null;
  /** Human-readable display name from the provider profile. */
  displayName?: string | null;
  /** Avatar image URL from the provider profile. */
  avatarUrl?: string | null;
  /** Team / squad label, when the user supplies one. */
  team?: string | null;
}

// ─── companion devices + pairings (Phase 3c) ─────────────────────────

/**
 * A registered companion-app device. Long-lived bearer tokens that
 * the companion sends as `Authorization: Bearer …` on its API calls.
 *
 * Token storage:
 *   The raw token is 32 random bytes encoded as base64url (~43 chars).
 *   We persist only its SHA-256 hash — a database-only compromise
 *   never yields a working token. On each verify, we hash the
 *   candidate the same way and look it up by `tokenHash` (indexed).
 *
 * Lifetime:
 *   Tokens DON'T expire by default. The user revokes them explicitly
 *   from the "Devices" UI (Phase 3e), or admins can mass-revoke if a
 *   laptop is lost. `revokedAt` flips non-null on revoke; the verify
 *   path treats those as not-found.
 *
 * `lastUsedAt` is bumped on every successful auth (throttled in the
 * verify helper) so the UI can show "this device last connected 3
 * minutes ago" without a separate heartbeat collection.
 */
export interface CompanionDevice {
  _id: ObjectId;
  userId: ObjectId;
  orgId: ObjectId;
  /** SHA-256 of the bearer token, base64url-encoded. */
  tokenHash: string;
  /** Human-readable label set during the pairing flow (e.g. "Maya's MacBook Pro"). */
  name: string;
  createdAt: Date;
  lastUsedAt: Date;
  /** When the user revoked the device. Null = active. */
  revokedAt: Date | null;
  createdByIp: string | null;
  createdByUa: string | null;
}

/** Scopes an MCP access token can carry. Every token can read;
 *  `goals:write` adds the tools that create and change data.
 *  `team:read` / `team:write` open a manager's own direct reports, and only
 *  while the user holds `manager.team.view` (modules/mcp/team-access.ts). */
export const ALL_MCP_SCOPES = ["goals:read", "goals:write", "team:read", "team:write"] as const;
export type McpScope = (typeof ALL_MCP_SCOPES)[number];

/**
 * Personal access token for the MCP endpoint (`/api/v1/mcp`). Same
 * custody as CompanionDevice: only the SHA-256 of the token is stored,
 * the plaintext is shown once at creation. `prefix` is the first
 * characters of the plaintext so the Settings list can tell tokens apart.
 */
export interface McpToken {
  _id: ObjectId;
  userId: ObjectId;
  orgId: ObjectId;
  /** SHA-256 of the bearer token, base64url-encoded. */
  tokenHash: string;
  /** Display-only leading characters of the token, e.g. "esh_mcp_a1b2". */
  prefix: string;
  /** User-chosen label, e.g. "Claude Desktop". */
  name: string;
  scopes: McpScope[];
  createdAt: Date;
  /** Null until the token is first used. */
  lastUsedAt: Date | null;
  /** Name/version the MCP client reported on its last call, if any. */
  lastClient: string | null;
  /** Hard expiry. Null = no expiry. */
  expiresAt: Date | null;
  /** When the user revoked the token. Null = active. */
  revokedAt: Date | null;
}

/**
 * An MCP client registered through OAuth dynamic client registration
 * (RFC 7591), e.g. Claude.ai or ChatGPT adding the MCP link as a custom
 * connector. `info` is the registered client metadata as the MCP SDK's
 * auth handlers read it (`client_secret` only for confidential clients).
 */
export interface McpOAuthClient {
  _id: ObjectId;
  clientId: string;
  info: Record<string, unknown>;
  createdAt: Date;
}

/** Where an OAuth grant is: waiting for consent, a code to redeem, or issued tokens. */
export type McpOAuthGrantStage = "pending" | "code" | "active";

/**
 * One OAuth authorization for the MCP endpoint, from the consent request
 * to the issued tokens. Secrets (request id, code, access and refresh
 * tokens) are stored as SHA-256 only. `expiresAt` drives a TTL index:
 * minutes while pending or a code, the refresh token's lifetime once
 * active.
 */
export interface McpOAuthGrant {
  _id: ObjectId;
  stage: McpOAuthGrantStage;
  clientId: string;
  clientName: string;
  redirectUri: string;
  codeChallenge: string;
  state: string | null;
  /** Scopes the client asked for (known ones only). */
  requestedScopes: McpScope[];
  resource: string | null;
  requestHash: string | null;
  codeHash: string | null;
  accessHash: string | null;
  refreshHash: string | null;
  accessExpiresAt: Date | null;
  /** Set on approval. */
  userId: ObjectId | null;
  orgId: ObjectId | null;
  scopes: McpScope[];
  createdAt: Date;
  approvedAt: Date | null;
  lastUsedAt: Date | null;
  lastClient: string | null;
  expiresAt: Date;
  revokedAt: Date | null;
}

/**
 * In-flight device pairing. Created when the companion calls
 * /companion/pair/start; consumed (turned into a CompanionDevice) when
 * the user approves it from a logged-in browser tab.
 *
 * `_id` IS the pairing code the companion polls with — readable enough
 * for the user to verify on screen (e.g. "XKCD-1234"). Pairing codes
 * have a 5-minute TTL via the Mongo index on `expiresAt`; the
 * approval flow refuses pairings whose expiresAt has passed.
 */
export interface CompanionPairing {
  _id: string;
  /** Companion's self-reported device name. Stored separately so the
   * approval UI can show the user what they're approving. */
  deviceName: string;
  /** Source IP of the companion's /pair/start call — surfaced in the
   * approval UI so the user can spot a stranger trying to attach. */
  createdByIp: string | null;
  createdByUa: string | null;
  createdAt: Date;
  expiresAt: Date;
  /** Set when the user clicks Approve in the browser. */
  approvedAt: Date | null;
  /** The user who approved. Set together with approvedAt. */
  approvedByUserId: ObjectId | null;
  /** SHA-256 of the bearer token minted on approval. Returned to the
   * polling companion ONCE in plaintext on the polling call that
   * observes the approval, then forgotten — we keep only the hash on
   * the CompanionDevice row. */
  pendingTokenHash: string | null;
  /** Set when the polling companion has fetched its token. After
   * this, /pair/poll returns "consumed" and the row can be cleaned
   * up by the TTL index. */
  consumedAt: Date | null;
}

// ─── auth tokens (invites + password resets) ────────────────────────

export type AuthTokenKind = "invite" | "password_reset" | "email_verify";

export const ALL_AUTH_TOKEN_KINDS: readonly AuthTokenKind[] = [
  "invite",
  "password_reset",
  "email_verify",
] as const;

export interface AuthToken {
  /**
   * SHA-256 hash of the plaintext token (base64url, 43 chars). The
   * plaintext goes in the email link; only the hash hits Mongo so a
   * DB-only compromise can't replay live tokens.
   */
  _id: string;
  userId: ObjectId;
  orgId: ObjectId;
  kind: AuthTokenKind;
  createdAt: Date;
  /** TTL — Mongo evicts past this. Index covers it. */
  expiresAt: Date;
  /** Set on first successful redemption; second use rejects. */
  usedAt: Date | null;
  createdByIp: string | null;
  createdByUa: string | null;
}

// ─── audit log ───────────────────────────────────────────────────────

export interface AuditLogEntry {
  _id: ObjectId;
  orgId: ObjectId;
  /** `null` for system-initiated actions (e.g. auto-snapshot). */
  actorUserId: ObjectId | null;
  actorRole: UserRole | null;
  /** Dot-namespaced action verb, e.g. "user.invite", "auth.login". */
  action: string;
  targetType: string | null;
  /** Polymorphic — ObjectId for db-resident targets, string for
   *  external (e.g. PR id). */
  targetId: string | null;
  /** Pre-mutation state. Always redacted of secrets at the call site. */
  before: unknown;
  after: unknown;
  ip: string | null;
  ua: string | null;
  ts: Date;
}

// ─── hub configs (M10.5) ─────────────────────────────────────────────

/**
 * Per-(orgId, hubId) override that merges on top of the shared
 * registry defaults in @espace-devhub/shared/hubs at resolution time.
 *
 * Every override field is OPTIONAL. Absent fields fall through to
 * the registry default. See modules/hubs/controller.ts for the merge
 * semantics (replace vs partial-replace per field).
 *
 * `null` on a scalar field means "no value" (passes through to the
 * default). `null` on a `pages.<slot>` ENTRY means "remove this slot
 * from the effective pages map".
 */
export interface HubConfig {
  _id: ObjectId;
  orgId: ObjectId;
  hubId: string;
  /** When false, the hub is filtered out of /hubs/me entirely. */
  enabled?: boolean | null;
  label?: string | null;
  description?: string | null;
  /** Replaces the registry default. Empty array is meaningful ("no
   *  integrations for this hub"). Null falls through. */
  allowedIntegrations?: string[] | null;
  /** Partial merge — only listed slot ids override. Null entries
   *  remove the slot from the effective map. */
  pages?: Record<string, string | null> | null;
  /** Replaces the registry default. */
  departments?: string[] | null;
  updatedBy: ObjectId | null;
  updatedAt: Date;
}

// ─── manager 1:1 notes ───────────────────────────────────────────────

/** Who can read a manager's note about a report. */
export type ManagerReportNoteVisibility = "private" | "shared-with-report";

/**
 * A manager's running 1:1 / check-in journal about one direct report
 * (`manager_report_notes`). Private notes are readable by their author
 * only; "shared-with-report" notes are also readable by the report via
 * GET /api/v1/my-manager-notes. Written through
 * /api/v1/manager/reports/:userId/notes (resolveReport-guarded).
 */
export interface ManagerReportNote {
  _id: ObjectId;
  orgId: ObjectId;
  managerId: ObjectId;
  reportId: ObjectId;
  /** Author's display name at write time — the report sees who wrote it. */
  managerName: string;
  body: string;
  visibility: ManagerReportNoteVisibility;
  createdAt: Date;
  updatedAt: Date;
}

// ─── claims about an automatic goal ─────────────────────────────────

/**
 * What a person says about a number the app reads by itself. Counts only once
 * their manager confirms it. Rules: modules/goal-claims, shared `needs.js`.
 */
export interface GoalClaim {
  _id: ObjectId;
  orgId: ObjectId;
  userId: ObjectId;
  goalId: string;
  kind: ClaimKind;
  /** The part's id, or the fix's id for a defect; "" for an explanation. */
  subject: string;
  subjectLabel: string;
  text: string;
  url: string | null;
  /** The quarter it was made in, "2026-Q4". */
  period: string;
  status: ClaimStatus;
  decision: { by: ObjectId; byName: string; at: Date; note: string } | null;
  createdAt: Date;
  updatedAt: Date;
}

// ─── trusted browsers (skip TOTP for 30 days) ────────────────────────

/**
 * One browser a user chose to trust after a successful TOTP code.
 * The browser holds a random token in the `dh_trusted` cookie; only
 * its sha256 lives here. TTL index on `expiresAt` reaps old rows.
 */
export interface TrustedDevice {
  _id: ObjectId;
  orgId: ObjectId;
  userId: ObjectId;
  tokenHash: string;
  userAgent: string | null;
  ip: string | null;
  createdAt: Date;
  lastUsedAt: Date;
  expiresAt: Date;
}
