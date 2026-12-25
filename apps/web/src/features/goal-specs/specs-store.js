"use client";

/**
 * API-direct store for classified GoalSpecs.
 *
 * History
 * ───────
 * Replaces the prior localStorage-primary + mirror store. The
 * <SpecsSync /> pull-and-merge mount is gone — hydration is now driven
 * by the consuming hook (useGoalSpecs) on session establishment.
 *
 * Same API-direct pattern as goals (C1), snapshots (C2), evidence (C3):
 * module-level state, useSyncExternalStore-friendly monotonic-tick
 * snapshot, idempotent hydration sharing an in-flight promise,
 * optimistic mutations with rollback on API failure, reset on
 * `auth:user-storage-cleared` so the next user's mount triggers a
 * fresh fetch.
 *
 * Spec shape is owned by `@espace-devhub/shared/goal-specs` — the same
 * validateSpec runs here and on the server, so a locally-accepted spec
 * passes server validation by construction.
 *
 * Backend: /api/v1/goal-specs
 *   GET         /          → { specs: {[goalId]: spec}, lastAnalyzedAt }
 *   PUT         /:goalId    → { spec, generatedAt }
 *   DELETE      /:goalId
 * Backend: /api/v1/goal-spec-meta
 *   GET         /          → { createdAt: {[goalId]: iso}, hireDate: iso|null }
 *
 * Tracking start (Decision 2 — a tracker counts from the day it was
 * created): the server's per-goal creation time and the user's hire date are
 * kept BESIDE the specs, not inside them — `validateSpec` strips unknown
 * fields, and they are facts about the row, not the plan. The read surfaces
 * (`readValidSpecs`, `useGoalSpecs`) stamp them onto each validated spec as
 * `spec.createdAt` / `spec.hireDate`, which the shared window model
 * (`composedCycleBounds` → `trackingStart`) reads. Never sent back: a save
 * re-validates, which drops them again.
 */

import { isAssignedGoalId, validateSpec } from "@espace-devhub/shared/goal-specs";

/** A shared goal's plan is its creator's — the server 403s any write. */
const READONLY = Object.freeze({
  ok: false,
  errors: ["This goal was shared with you; only the person who shared it can change its plan."],
});
import { apiDelete, apiGet, apiPut } from "@/lib/api-client";
import { onAgentChange } from "@/lib/agent-changes";

const CHANGE_EVENT = "goal-specs:change";

export const SPECS_CHANGE_EVENT = CHANGE_EVENT;
/** Legacy localStorage key — retained as an export for back-compat with
 *  any importer that referenced it. No longer used for persistence. */
export const SPECS_STORAGE_KEY = "espace-devhub:goal-specs";

/* ─────────────────────── state ─────────────────────── */

const INITIAL_STATE = Object.freeze({
  /** True while the initial `GET /goal-specs` is in flight. */
  loading: false,
  /** Whether the hydration GET has resolved for the active session. */
  fetched: false,
  /** Last fetch / write error envelope or null. */
  error: null,
  /** Map of `{ [goalId]: spec }`. */
  specs: {},
  /** Epoch ms of the latest spec generation (server's max generatedAt). */
  lastAnalyzedAt: 0,
  /** `{ [goalId]: iso }` — when each tracker was created (server). */
  createdAt: {},
  /** The user's hire date (ISO) or null — a later floor for tracking. */
  hireDate: null,
});

let state = INITIAL_STATE;
let inflightFetch = null;
let snapshotTick = 0;

function bumpSnapshot() {
  snapshotTick += 1;
}

function emit() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function setState(patch) {
  state = { ...state, ...patch };
  bumpSnapshot();
  emit();
}

/** Read the current state synchronously. */
export function getSpecsState() {
  return state;
}

/** Subscribe to state changes. Returns an unsubscribe. */
export function subscribeSpecs(cb) {
  if (typeof window === "undefined") return () => {};
  const handler = () => cb();
  window.addEventListener(CHANGE_EVENT, handler);
  return () => window.removeEventListener(CHANGE_EVENT, handler);
}

/** Monotonic tick for useSyncExternalStore — increments on every change.
 *  Consumers read the actual specs via readSpecs() / readValidSpecs(). */
export function getSpecsSnapshot() {
  return snapshotTick;
}
export function getSpecsServerSnapshot() {
  return 0;
}

/** Reset in-memory state. Called by the auth-transition listener. */
export function resetSpecs() {
  state = INITIAL_STATE;
  inflightFetch = null;
  bumpSnapshot();
  emit();
}

if (typeof window !== "undefined") {
  window.addEventListener("auth:user-storage-cleared", resetSpecs);
  onAgentChange(() => state.fetched && fetchSpecs());
}

/* ─────────────────────── reads ─────────────────────── */

/**
 * `spec` with its tracking-start facts stamped on (`createdAt`, `hireDate`)
 * when known. Returns the same object when there's nothing to add.
 */
export function withTrackingMeta(goalId, spec) {
  if (!spec || typeof spec !== "object") return spec;
  const createdAt = state.createdAt?.[goalId] ?? null;
  const hireDate = state.hireDate ?? null;
  if (!createdAt && !hireDate) return spec;
  return {
    ...spec,
    ...(createdAt ? { createdAt } : {}),
    ...(hireDate ? { hireDate } : {}),
  };
}

/** The tracking-meta maps — a memo dependency for readers that stamp specs. */
export function readTrackingMeta() {
  return { createdAt: state.createdAt, hireDate: state.hireDate };
}

/**
 * Synchronous read of the whole store: `{ specs, lastAnalyzedAt }`.
 * Empty before hydration completes — pair with useGoalSpecs() to drive
 * the fetch.
 */
export function readSpecs() {
  return { specs: state.specs, lastAnalyzedAt: state.lastAnalyzedAt };
}

/**
 * Return a plain object `{ [goalId]: spec }` for just the valid specs.
 * Use readSpecs() when you need to surface validation errors.
 */
export function readValidSpecs() {
  const out = {};
  for (const [goalId, value] of Object.entries(state.specs)) {
    const res = validateSpec(value);
    if (res.ok) out[goalId] = withTrackingMeta(goalId, res.spec);
  }
  return out;
}

/* ─────────────────────── hydration ─────────────────────── */

/**
 * Idempotent — concurrent callers share the in-flight promise. The
 * empty-server case replaces in-memory state with `{}` so a fresh
 * sign-in never inherits the prior user's specs.
 */
export async function fetchSpecs() {
  if (inflightFetch) return inflightFetch;
  // Loading is the first time; a reload keeps showing what is there.
  setState({ loading: !state.fetched, error: null });
  inflightFetch = (async () => {
    const [r, meta] = await Promise.all([
      apiGet("/goal-specs"),
      apiGet("/goal-spec-meta").catch(() => null),
    ]);
    inflightFetch = null;
    if (!r.ok) {
      const isAuth =
        r.error?.code === "unauthenticated" ||
        r.error?.code === "totp_required";
      setState({ loading: false, error: isAuth ? null : r.error });
      return state.specs;
    }
    const specs =
      r.data?.specs && typeof r.data.specs === "object" ? r.data.specs : {};
    const lastAnalyzedAt =
      typeof r.data?.lastAnalyzedAt === "number" ? r.data.lastAnalyzedAt : 0;
    // Tracking meta is best-effort: an older API without the endpoint just
    // means every tracker counts from its cycle start, as before.
    const metaOk = meta?.ok && meta.data && typeof meta.data === "object";
    const createdAt = { ...state.createdAt };
    if (metaOk && meta.data.createdAt && typeof meta.data.createdAt === "object") {
      for (const [id, iso] of Object.entries(meta.data.createdAt)) {
        if (typeof iso === "string" && iso) createdAt[id] = iso;
      }
    }
    const hireDate =
      metaOk && typeof meta.data.hireDate === "string" && meta.data.hireDate
        ? meta.data.hireDate
        : metaOk
          ? null
          : state.hireDate;
    setState({
      loading: false,
      fetched: true,
      error: null,
      specs,
      lastAnalyzedAt,
      createdAt,
      hireDate,
    });
    return specs;
  })();
  return inflightFetch;
}

/* ─────────────────────── writes ─────────────────────── */

/**
 * Save a spec, replacing any existing one for the same goalId.
 *
 * Stays SYNCHRONOUS-returning: validates locally and returns the
 * validateSpec result so the classifier's commit flow can branch on
 * `res.ok`. The API PUT fires in the background (optimistic insert +
 * targeted rollback on failure). The server runs the same validator,
 * so a locally-accepted spec passes server validation.
 *
 * `opts.replace` — a deliberate WHOLE-widget replacement (e.g. the user
 * describes their own COMPOSED tracker). This bypasses the locked-tiers
 * preserve below: the new widget kind carries its own tiers/ladder, and
 * keeping a prior widget's locked tiers (worse: a numeric tierScale) on a
 * different widget kind would attach criteria the user never approved.
 */
export function saveSpec(spec, { replace = false } = {}) {
  if (isAssignedGoalId(spec?.goalId)) return READONLY;
  // Locked tiers are the user's contract — a re-analysis (or any external
  // save) must NOT overwrite them. When the stored spec is locked, carry its
  // tiers/ladders + the lock flag onto the incoming spec before validating.
  // (Explicit tier edits go through `updateSpecTiers`, which bypasses this;
  // a `replace` save bypasses it too — see the opts doc above.)
  let input = spec;
  const existing = spec?.goalId ? state.specs[spec.goalId] : null;
  if (!replace && existing?.tiersLocked === true) {
    input = {
      ...spec,
      tiers: existing.tiers,
      cadenceTiers: existing.cadenceTiers,
      tierScale: existing.tierScale,
      tiersLocked: true,
    };
  }
  const res = validateSpec(input);
  if (!res.ok) return res;
  const goalId = res.spec.goalId;
  const prior = state.specs[goalId];
  // A tracker created now counts from now — mirror the row the PUT is about
  // to insert so the windows before today read "before" immediately, not
  // only after the next hydration. Never overwrites a known creation time.
  const createdAt = state.createdAt?.[goalId]
    ? state.createdAt
    : { ...state.createdAt, [goalId]: new Date().toISOString() };
  setState({ specs: { ...state.specs, [goalId]: res.spec }, createdAt, error: null });
  // `persisted` resolves true once the server has the row — a caller that
  // must act on the STORED spec next (submit-approval) awaits it.
  const persisted = putSpecRemote(goalId, res.spec, prior);
  return { ...res, persisted };
}

/**
 * Set a goal's achievement-tier criteria (the tier editor's save path).
 * `ladders` is `{ tiers, cadenceTiers }` — the whole-cycle ladder and the
 * one-window ladder; a key left out leaves that ladder untouched (null
 * clears it). `locked` true marks the criteria as user-owned so re-analysis
 * preserves them; false drops the lock (next re-analysis may regenerate).
 * Bypasses saveSpec's preserve guard because this IS the explicit user edit.
 */
export function updateSpecTiers(goalId, ladders, locked) {
  if (isAssignedGoalId(goalId)) return READONLY;
  const existing = goalId ? state.specs[goalId] : null;
  if (!existing) return { ok: false, errors: ["no spec for goal"] };
  const next = { ...existing, tiersLocked: locked === true };
  if (ladders && "tiers" in ladders) next.tiers = ladders.tiers;
  if (ladders && "cadenceTiers" in ladders) next.cadenceTiers = ladders.cadenceTiers;
  const res = validateSpec(next);
  if (!res.ok) return res;
  setState({ specs: { ...state.specs, [goalId]: res.spec }, error: null });
  // The ONLY save that may change a locked (manager-edited) ladder: every
  // other path omits `tiersEdit`, so the server keeps the stored ladders.
  void putSpecRemote(goalId, res.spec, existing, { tiersEdit: true });
  return res;
}

async function putSpecRemote(goalId, spec, prior, { tiersEdit = false } = {}) {
  const path = `/goal-specs/${encodeURIComponent(goalId)}${tiersEdit ? "?tiersEdit=1" : ""}`;
  const r = await apiPut(path, spec);
  if (r.ok) {
    // Server owns generatedAt — thread it into lastAnalyzedAt so the
    // "last analyzed" marker tracks the server clock.
    const genTs = r.data?.generatedAt ? Date.parse(r.data.generatedAt) : 0;
    if (genTs && genTs > state.lastAnalyzedAt) {
      setState({ lastAnalyzedAt: genTs });
    }
    // Server owns `approval` too: a new COMPOSED tracker is stored pending
    // even when this client didn't ask (the hard BYO gate), and a forged
    // block is dropped. Adopt what was stored so the UI shows the pending
    // shell now, not after the next reload.
    // Same for a locked ladder the server kept over this (stale) save.
    const stored = r.data?.spec;
    const adoptKeys = stored
      ? ["approval", ...(stored.tiersLocked === true ? ["tiers", "cadenceTiers", "tiersLocked"] : [])]
      : [];
    const differs = adoptKeys.filter(
      (k) => JSON.stringify(stored[k] ?? null) !== JSON.stringify(spec[k] ?? null),
    );
    if (differs.length && state.specs[goalId] === spec) {
      const adopted = { ...spec };
      for (const k of differs) {
        if (stored[k] == null) delete adopted[k];
        else adopted[k] = stored[k];
      }
      setState({ specs: { ...state.specs, [goalId]: adopted } });
    }
    return true;
  }
  if (
    r.error?.code === "unauthenticated" ||
    r.error?.code === "totp_required"
  ) {
    return false;
  }
  // Targeted rollback — and only if a concurrent save didn't overwrite
  // it in the meantime. Restore the spec that was there BEFORE the
  // optimistic write; a goal that had a working widget yesterday must
  // not lose it to one failed re-save (deleting here also re-triggers
  // any "no spec yet" recovery paths, which can amplify a transient
  // server error into a save loop). Only a goal that had no spec at
  // all rolls back to "no spec".
  if (state.specs[goalId] === spec) {
    const next = { ...state.specs };
    if (prior) next[goalId] = prior;
    else delete next[goalId];
    setState({ specs: next, error: r.error });
  } else {
    setState({ error: r.error });
  }
  // eslint-disable-next-line no-console
  console.warn("[goal-specs] save failed:", r.error?.code, r.error?.message);
  return false;
}

/** Remove a single spec by goalId. No-op when absent. */
export function removeSpec(goalId) {
  if (!goalId || !state.specs[goalId] || isAssignedGoalId(goalId)) return;
  const removed = state.specs[goalId];
  const next = { ...state.specs };
  delete next[goalId];
  setState({ specs: next, error: null });
  void removeSpecRemote(goalId, removed);
}

async function removeSpecRemote(goalId, removed) {
  const r = await apiDelete(`/goal-specs/${encodeURIComponent(goalId)}`);
  if (r.ok) return;
  // 404 → server already doesn't have it; keep the optimistic removal.
  if (r.error?.code === "not_found" || r.status === 404) return;
  if (
    r.error?.code === "unauthenticated" ||
    r.error?.code === "totp_required"
  ) {
    return false;
  }
  // Rollback the removal if nothing re-created the entry meanwhile.
  if (!state.specs[goalId]) {
    setState({ specs: { ...state.specs, [goalId]: removed }, error: r.error });
  } else {
    setState({ error: r.error });
  }
  // eslint-disable-next-line no-console
  console.warn("[goal-specs] remove failed:", r.error?.code, r.error?.message);
}

/**
 * Wipe all specs (used by "Re-analyze all" after the user confirms).
 * Optimistically clears in-memory, then fires a DELETE per known goalId
 * so a refresh doesn't re-hydrate the old specs from the server.
 */
export function clearSpecs() {
  // Shared goals' specs aren't the user's to wipe — keep them in place.
  const kept = Object.fromEntries(
    Object.entries(state.specs).filter(([id]) => isAssignedGoalId(id)),
  );
  const ids = Object.keys(state.specs).filter((id) => !isAssignedGoalId(id));
  setState({ specs: kept, lastAnalyzedAt: 0, error: null });
  if (ids.length === 0) return;
  void Promise.all(
    ids.map((id) =>
      apiDelete(`/goal-specs/${encodeURIComponent(id)}`).catch(() => null),
    ),
  );
}

/**
 * Would replacing `prev` with `next` change the SHAPE of what gets logged?
 * Widget kind or variant changing means the goal's entries belong to a
 * different tracker and must be wiped; a same-shape re-analysis (new
 * reasoning, new tiers, tweaked target) keeps them. Also true when there
 * is no prior spec to compare — nothing to wipe then anyway.
 */
export function specShapeChanged(prev, next) {
  if (!prev || !next) return true;
  return prev.widget !== next.widget || prev.kind !== next.kind;
}

/**
 * Record the completion timestamp of the latest full-tree analysis.
 *
 * Local marker only — the server derives lastAnalyzedAt from each
 * spec's generatedAt (refreshed on every PUT), so there's no dedicated
 * endpoint to set it. On the next hydration it's recomputed from the
 * server's view.
 */
export function markAnalyzedAt(ts = Date.now()) {
  setState({ lastAnalyzedAt: ts });
}

/**
 * Bulk replace — used by import / restore flows. Each incoming value is
 * validated; invalid ones are skipped and collected in `skipped`. Valid
 * specs are written in-memory and PUT to the API in the background.
 */
export function replaceSpecs(map) {
  const entries = Object.entries(map || {});
  const specs = {};
  const skipped = [];
  for (const [goalId, value] of entries) {
    if (isAssignedGoalId(goalId)) continue;
    const res = validateSpec({ ...value, goalId });
    if (res.ok) specs[goalId] = res.spec;
    else skipped.push({ goalId, errors: res.errors });
  }
  const shared = Object.fromEntries(
    Object.entries(state.specs).filter(([id]) => isAssignedGoalId(id)),
  );
  const nowIso = new Date().toISOString();
  const createdAt = { ...state.createdAt };
  for (const goalId of Object.keys(specs)) if (!createdAt[goalId]) createdAt[goalId] = nowIso;
  setState({ specs: { ...specs, ...shared }, lastAnalyzedAt: Date.now(), createdAt, error: null });
  void Promise.all(
    Object.entries(specs).map(([goalId, spec]) =>
      apiPut(`/goal-specs/${encodeURIComponent(goalId)}`, spec).catch(
        () => null,
      ),
    ),
  );
  return { saved: Object.keys(specs).length, skipped };
}
