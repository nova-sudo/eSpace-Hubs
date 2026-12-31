/**
 * Manager goal-health — pure derivation of a report's per-goal status.
 *
 * A deliberately COARSE, honest read for the manager's board: it reports
 * facts the server can compute from stored data — readiness, auto-vs-
 * manual, whether there's any data, delegation, and the latest AI tier
 * verdict — WITHOUT replicating the dev hub's live cadence-window pace
 * engine (compliance.js / cadence-windows.js in apps/web). That engine
 * needs client-local window/lock state; porting it server-side is a
 * follow-up (see docs/manager-hub-plan.md). The AI tier verdict — the
 * signal a manager most cares about — is the SAME row the dev's own hub
 * reads (goal_tier_verdicts), so there's no divergence on grade.
 *
 * The readiness enum values mirror GOAL_READINESS in
 * apps/web/src/features/goal-widgets/readiness.js so the web client's
 * `readinessLabel` maps them directly. Keep the two in sync.
 *
 * Pure — no IO, no Mongo. The controller does the reads and feeds the
 * parts in.
 */

import {
  SPEC_KIND_META,
  SPEC_VARIANTS,
  buildCycleWindows,
  composedCycleBounds,
  goalStatus,
  isScorecard,
  isSingleRecordWidget,
  scorecardPartId,
  scorecardParts,
  scorecardStatus,
  specCadence,
} from "@espace-devhub/shared/goal-specs";

/** The shared status keys ("behind" · "on-pace" · …). */
export type GoalStatusKey = ReturnType<typeof goalStatus>["status"];
import type { ContextAnswer } from "../../db/types.js";

export type Readiness =
  | "unclassified"
  | "untrackable"
  | "pending-approval"
  | "changes-requested"
  | "delegated"
  | "needs-context"
  | "ready";

export type GoalStatus =
  | "unclassified"
  | "untrackable"
  | "delegated"
  | "needs_setup"
  | "auto"
  | "no_data"
  | "tracking";

export type SpecVariant = "auto" | "manual" | "hybrid";

type Spec = Record<string, unknown>;

function asObj(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
}

/**
 * Best-effort context completeness: every required context question has a
 * non-empty answer. Approximates the web's `isContextComplete`; when the
 * question list is absent we fall back to "any answer recorded".
 */
export function contextComplete(
  spec: Spec | null,
  answers: Record<string, ContextAnswer>,
): boolean {
  const ctx = asObj(spec?.context ?? null);
  if (!ctx || ctx.required !== true) return true;
  const questions = Array.isArray(ctx.questions) ? ctx.questions : [];
  if (questions.length === 0) return Object.keys(answers ?? {}).length > 0;
  return questions.every((q) => {
    const id = asObj(q)?.id;
    if (typeof id !== "string") return true; // unparseable → don't block
    const a = answers?.[id];
    if (a == null) return false;
    if (Array.isArray(a)) return a.length > 0;
    if (typeof a === "string") return a.trim().length > 0;
    return true;
  });
}

/**
 * The single readiness gate — mirrors `goalReadiness` in
 * apps/web/src/features/goal-widgets/readiness.js.
 */
export function goalReadiness(spec: Spec | null, ctxComplete: boolean): Readiness {
  if (!spec) return "unclassified";
  if (spec.untrackable) return "untrackable";
  // Approval flow — this mirror had drifted from the web gate: a
  // pending/rejected BYO tracker read "ready" on the manager's board.
  const approvalStatus = asObj(spec.approval)?.status;
  if (approvalStatus === "rejected") return "changes-requested";
  if (approvalStatus === "pending") return "pending-approval";
  if (asObj(spec.delegated)?.delegated === true) return "delegated";
  if (asObj(spec.context)?.required === true && !ctxComplete) {
    return "needs-context";
  }
  return "ready";
}

export function specVariant(spec: Spec | null): SpecVariant | null {
  if (!spec || typeof spec.widget !== "string") return null;
  const meta = (SPEC_KIND_META as Record<string, { variant?: string }>)[
    spec.widget
  ];
  return (meta?.variant as SpecVariant) ?? "manual";
}

export function specKindLabel(spec: Spec | null): string | null {
  if (!spec || typeof spec.widget !== "string") return null;
  const meta = (SPEC_KIND_META as Record<string, { label?: string }>)[
    spec.widget
  ];
  return meta?.label ?? spec.widget;
}

/**
 * When a tracker started counting: the day it was made, or its first entry when
 * a re-save gave it a newer date, but never before its approval. Periods that
 * ended earlier are nobody's to fill.
 */
export function trackerStartedAt(created: Date, firstEntry: Date | null, spec: Spec | null | undefined): Date {
  const start = firstEntry && firstEntry < created ? firstEntry : created;
  const approval = asObj(spec?.approval ?? null);
  const at = approval?.reviewedAt;
  const reviewed = typeof at === "number" ? at : typeof at === "string" ? Date.parse(at) : NaN;
  return approval?.status === "approved" && reviewed > start.getTime() ? new Date(reviewed) : start;
}

/** The delegated judge ("manager" | "senior" | "peer") or null. */
export function delegatedJudge(spec: Spec | null): string | null {
  const d = asObj(spec?.delegated ?? null);
  if (d?.delegated !== true) return null;
  return typeof d.judge === "string" ? d.judge : null;
}

/**
 * Whether an AI grade counts for this goal. It doesn't while someone else
 * judges it, while it can't be tracked, or before its setup questions are
 * answered: a grade made earlier stays stored but no longer applies. Mirrors
 * `specNeedsSetup` in apps/web/src/features/goal-tiers/use-goal-tier.js.
 */
export function aiGradeCounts(spec: Spec | null, ctxComplete: boolean): boolean {
  if (!spec) return true;
  if (spec.untrackable) return false;
  if (asObj(spec.delegated)?.delegated === true) return false;
  return asObj(spec.context)?.required !== true || ctxComplete;
}

/** The grade to show: the manager's, else the AI's when it counts. */
export function displayedVerdict<M, A>(args: {
  spec: Spec | null;
  contextComplete: boolean;
  manager: M | null;
  ai: A | null;
}): { source: "manager"; verdict: M } | { source: "ai"; verdict: A } | null {
  if (args.manager) return { source: "manager", verdict: args.manager };
  if (args.ai && aiGradeCounts(args.spec, args.contextComplete)) return { source: "ai", verdict: args.ai };
  return null;
}

/**
 * Collapse readiness + variant + data-presence into one board status.
 * AUTO goals are computed (no fill obligation); a ready manual goal with
 * no entries is "no data", otherwise "tracking" (the tier verdict, not
 * this status, carries achievement).
 */
export function deriveStatus(
  readiness: Readiness,
  variant: SpecVariant | null,
  hasEntries: boolean,
): GoalStatus {
  switch (readiness) {
    case "unclassified":
      return "unclassified";
    case "untrackable":
      return "untrackable";
    case "delegated":
      return "delegated";
    case "needs-context":
      return "needs_setup";
    default:
      if (variant === SPEC_VARIANTS.AUTO) return "auto";
      return hasEntries ? "tracking" : "no_data";
  }
}

// ─── the shared status model ─────────────────────────────────────────

/** What an automatic goal's saved readings measure, or null for a manual one. */
export function readingSource(
  spec: Spec | null,
  variant: SpecVariant | null,
): { widget: string; labelMode: string | null } | null {
  if (variant !== SPEC_VARIANTS.AUTO || typeof spec?.widget !== "string") return null;
  const mode = asObj(spec.source)?.labelMode;
  return { widget: spec.widget, labelMode: typeof mode === "string" ? mode : null };
}

export type PeriodState = "filled" | "settled" | "owed" | "current" | "future" | "before";

/** One cadence window of a goal; `end` is its last day. */
export interface GoalPeriod {
  key: string;
  label: string;
  start: string;
  end: string;
  state: PeriodState;
}

const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

function periodsOf(cycle: unknown): GoalPeriod[] | null {
  const windows = (cycle as {
    windows?: Array<{ key: string; label: string; start: number; end: number; state: PeriodState }>;
  } | null)?.windows;
  return windows
    ? windows.map((w) => ({ key: w.key, label: w.label, start: isoDay(w.start), end: isoDay(w.end - 1), state: w.state }))
    : null;
}

export interface SharedGoalStatus {
  status: GoalStatusKey;
  label: string;
  tone: string;
  reason: string | null;
  quiet: number;
  logged: { done: number; due: number; owed: number } | null;
  /** Every cadence window with its state; null when the goal has none. */
  periods: GoalPeriod[] | null;
}

/** The ids a scorecard's parts keep their entries under. */
export function scorecardPartIds(spec: Spec | null, goalId: string): string[] {
  const parts = asObj(spec?.scorecard)?.components;
  return Array.isArray(parts) ? parts.map((_, i) => scorecardPartId(goalId, i)) : [];
}

/** Settle locks (`<goalId>::<window>`) per goal; a scorecard part's under the part's own id. */
export function locksByGoalId(keys: string[]): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const k of keys) {
    const m = /^(.+?(?:::sc\d+)?)::(.+)$/.exec(k);
    if (!m) continue;
    if (!out.has(m[1])) out.set(m[1], new Set());
    out.get(m[1])!.add(m[2]);
  }
  return out;
}

/**
 * One goal's status in the SAME vocabulary the dev sees on Home, Goals and
 * Evidence — `goalStatus` from the shared package over the same cadence
 * windows (`buildCycleWindows` with the goal's settle locks and tracking
 * start). The server used to stop at "tracking", which showed a manager a
 * slipping goal as green while the dev's own Home said "Behind". A scorecard's status
 * comes from its parts, by the shared `scorecardStatus` the dev's pages use.
 */
export function sharedGoalStatus(args: {
  spec: Spec | null;
  readiness: Readiness;
  /** `ts` (epoch ms) of every entry for this goal. */
  entryTs: number[];
  /** Window keys the report settled ("nothing to report") for this goal. */
  lockedKeys: Set<string>;
  /** When the tracker started counting (creation / approval), or null. */
  createdAt: Date | null;
  hireDate: Date | null;
  /** The displayed tier — the manager's verdict over the AI's. */
  tier: string | null;
  now?: number;
  /** Reads a scorecard's parts, which keep their entries and locks under their own ids. */
  parts?: {
    goalId: string;
    entryTs: (partId: string) => number[];
    lockedKeys: (partId: string) => Set<string>;
  };
}): SharedGoalStatus {
  const { spec, readiness } = args;
  const now = args.now ?? Date.now();
  const variant = specVariant(spec);
  const auto =
    variant === SPEC_VARIANTS.AUTO && (spec as { kind?: unknown } | null)?.kind !== SPEC_VARIANTS.HYBRID;
  const stamped = {
    ...spec,
    createdAt: args.createdAt ? args.createdAt.toISOString() : undefined,
    hireDate: args.hireDate ? args.hireDate.toISOString() : undefined,
  };
  if (args.parts && readiness === "ready" && isScorecard(spec)) {
    const { goalId, entryTs, lockedKeys } = args.parts;
    const s = scorecardStatus(
      scorecardParts(stamped, goalId, {
        readEntries: (id) => entryTs(id).map((ts) => ({ ts })),
        lockedKeysFor: lockedKeys,
        now,
      }),
      { tier: args.tier },
    );
    return { status: s.status, label: s.label, tone: s.tone, reason: s.reason, quiet: s.quiet, logged: s.logged, periods: null };
  }
  let cycle: unknown = null;
  let cadence: string | null = null;
  if (spec && readiness === "ready" && !auto) {
    const widget = typeof spec.widget === "string" ? spec.widget : "";
    cadence = isSingleRecordWidget(widget) ? null : specCadence(spec);
    cycle = buildCycleWindows({
      entries: args.entryTs.map((ts) => ({ ts })),
      cadence,
      now,
      ...composedCycleBounds(stamped),
      lockedKeys: args.lockedKeys,
    });
  }
  const s = goalStatus({
    hasTracker: Boolean(spec),
    ready: readiness === "ready",
    auto,
    cycle,
    hasData: args.entryTs.length > 0,
    tier: args.tier,
    cadence,
  });
  return {
    status: s.status,
    label: s.label,
    tone: s.tone,
    reason: s.reason,
    quiet: s.quiet,
    logged: s.logged,
    periods: periodsOf(cycle),
  };
}
