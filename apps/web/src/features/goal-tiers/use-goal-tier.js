"use client";

/**
 * AI tier verdict for one goal.
 *
 * Reads the goal's classifier-distilled tiers (`spec.tiers`) + the
 * latest snapshot reading for the goal, grades once per day (cached in
 * goal-tier-store), and returns the current verdict reactively.
 *
 *   const { hasTiers, verdict, loading, regrade } = useGoalTier(goalId, spec);
 *   verdict = { tier: "not_achieved"|"achieved"|"over_achieved"|"role_model",
 *               reasoning, confidence } | null
 */

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useSnapshots } from "@/features/snapshots";
import {
  useGoalInputs,
  getInputsState,
  currentPeriodKey,
  buildCycleWindows,
  cadenceConsistency,
  composedCycleBounds,
  requiresEvidence,
  cycleEvidence,
  cycleEvidenceToText,
} from "@/features/goal-inputs";
import { useGoalContext, useIsContextComplete } from "@/features/goal-context";
import { SPEC_KINDS, specCadence, isSingleRecordWidget, resolveLadders } from "@/features/goal-specs";
import { fieldsForPeriodKey } from "./composed-field-resolution.js";
import { useEvidenceManifest, evidenceManifestToText } from "./use-evidence-manifest.js";
import { readLocks, useGoalLocks } from "@/features/goal-locks";
import {
  gradeGoalTier,
  getGoalTiersServerSnapshot,
  getGoalTiersSnapshot,
  hydrateGoalTiers,
  persistDisplayedVerdict,
  readGoalTier,
  setGoalTierVerdict,
  subscribeGoalTiers,
} from "./goal-tier-store";
import { TIER_ORDER, TIER_LABELS } from "./tier-diff";
import {
  consumeFillIntent,
  peekFillIntent,
  recordTierTransition,
} from "./tier-transitions-store";
import {
  hydrateManagerVerdicts,
  readManagerVerdict,
  subscribeManagerVerdicts,
  getManagerVerdictsSnapshot,
  getManagerVerdictsServerSnapshot,
} from "./manager-verdict-store";
import {
  hydrateTierPolicies,
  readTierPolicy,
  subscribeTierPolicies,
  getTierPoliciesSnapshot,
  getTierPoliciesServerSnapshot,
} from "./tier-policy-store";
import {
  getGoalLiveReadingsServerSnapshot,
  getGoalLiveReadingsSnapshot,
  readGoalLiveReading,
  subscribeGoalLiveReadings,
} from "./live-readings-store";
import { currentReadings, gradeNumericTier, numericReadingFor } from "./grade-numeric";
import {
  inferIncidentMode,
  filterByPeriod,
  isDefectEntry,
  latestDeliverables,
  summarizeDefects,
  defectRatePct,
  incidentHasCurrentData,
  summarizeTimeliness,
} from "@/lib/defects";

/** Shown when there's no usable reading yet — deferred, not "not achieved". */
const AWAITING_VERDICT = Object.freeze({
  tier: null,
  awaiting: true,
  reasoning: "Awaiting data — fill the check-in or connect the source.",
  confidence: "low",
});

/**
 * Shown while the goal still needs setup (context questions unanswered,
 * untrackable, or delegated). A not-ready goal can't be filled, so grading it
 * against whatever stale entries exist produced verdicts like "over achieved"
 * under a "define before tracking" form. Deferred until the user finishes
 * setup — the same readiness gate the widget resolver and check-in obey.
 */
const SETUP_VERDICT = Object.freeze({
  tier: null,
  awaiting: true,
  pendingSetup: true,
  reasoning: "Setup incomplete — finish defining this goal before it's graded.",
  confidence: "low",
});

/**
 * Readiness predicate, inlined rather than imported from
 * `@/features/goal-widgets` (goalReadiness): goal-widgets' barrel imports
 * this feature for the ladder/badge, so importing back would close an
 * ES-module cycle. Keep in sync with `goal-widgets/readiness.js`.
 */
function specNeedsSetup(spec, contextComplete) {
  if (!spec) return false; // no spec → hasTiers is false anyway
  if (spec.untrackable) return true;
  if (spec.delegated?.delegated) return true;
  return !!(spec.context?.required && !contextComplete);
}

function hashStr(s) {
  let h = 0;
  for (let i = 0; i < s.length; i += 1) h = (h * 31 + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/** Most recent snapshot reading for a goal (snapshots are newest-first). */
function latestReadingFor(snapshots, goalId) {
  if (!Array.isArray(snapshots) || !goalId) return null;
  for (const s of snapshots) {
    const r = s?.goalReadings?.[goalId];
    if (r) return r;
  }
  return null;
}

/** Compact, model-friendly summary of a goal's current reading. */
function readingToText(reading) {
  if (!reading || typeof reading !== "object") return "";
  const bits = [];
  if (reading.cumulative != null) bits.push(`current value: ${reading.cumulative}`);
  if (reading.weekContribution != null)
    bits.push(`this period: ${reading.weekContribution}`);
  if (reading.target && reading.target.value != null) {
    bits.push(`target: ${reading.target.op || ""} ${reading.target.value}`.trim());
  }
  if (reading.windowMet != null)
    bits.push(`target met: ${reading.windowMet ? "yes" : "no"}`);
  if (reading.onPace != null) bits.push(`on pace: ${reading.onPace ? "yes" : "no"}`);
  if (reading.cadenceWindow) bits.push(`window: ${reading.cadenceWindow}`);
  return bits.join("; ");
}

/**
 * Build the "current data" the grader sees. For MANUAL-family widgets we
 * read the LIVE goal-inputs the widget itself renders (the latest entry),
 * so a 100%-complete milestone reads as 100% — not "(no data)" as it did
 * when we only passed the snapshot reading (which is empty for
 * recurring-milestone / incident / scorecard widgets). AUTO widgets fall
 * back to the snapshot reading (captureGoalReadings populates those).
 */
export function buildCurrentData(spec, entries, reading, liveReading) {
  const body = currentDataBody(spec, entries, reading, liveReading);
  const notes = noteLines(entries);
  if (notes.length === 0) return body;
  // Appended rather than woven into each branch: every widget kind stores its
  // note in the same place on the entry, so one seam carries all of them and
  // no future widget can forget to pass it on.
  return [body, `notes written alongside these readings:`, ...notes.map((n) => `• ${n}`)].join(
    "\n",
  );
}

function currentDataBody(spec, entries, reading, liveReading) {
  const widget = spec?.widget;
  const list = Array.isArray(entries) ? entries : [];
  const latest = list.length ? list[list.length - 1] : null;

  switch (widget) {
    // Composite widget — its component values (SWR sources, sub-goal inputs,
    // rubric verdicts) only exist inside the mounted widget, which publishes
    // them as a live reading. Grade on that; the snapshot reading is the
    // fallback for devices where the widget hasn't rendered yet.
    case SPEC_KINDS.SCORECARD:
      return liveScorecardToText(liveReading) || readingToText(reading);
    // One-time checklist — the latest entry IS the whole picture.
    case SPEC_KINDS.MILESTONE: {
      const items = Array.isArray(latest?.value?.items) ? latest.value.items : [];
      if (items.length === 0) return readingToText(reading);
      const done = items.filter((it) => it && it.done).length;
      const total = items.length;
      const pct = Math.round((done / total) * 100);
      const open = items
        .filter((it) => it && !it.done)
        .map((it) => it.label)
        .filter(Boolean);
      const evidence = evidenceLines(items);
      return [
        `${done}/${total} checklist items complete (${pct}%)`,
        open.length
          ? `incomplete: ${open.slice(0, 8).join("; ")}`
          : "all items complete",
        evidence ? `evidence provided — ${evidence}` : "no evidence attached",
      ].join("; ");
    }
    // Period-resetting checklist — tiers like "all items EVERY quarter" need
    // the WHOLE history, not just the current period. Summarise every tracked
    // period + the streak so the grader can actually evaluate "every period".
    case SPEC_KINDS.RECURRING_MILESTONE: {
      const summary = recurringMilestoneSummary(list);
      if (!summary) return readingToText(reading);
      const perPeriod = summary.rows
        .map(
          (r) =>
            `${r.pk}: ${r.done}/${r.total} ${
              r.complete
                ? "complete"
                : `INCOMPLETE${r.open.length ? ` (missing: ${r.open.slice(0, 6).join(", ")})` : ""}`
            }`,
        )
        .join("; ");
      const evidence = summary.rows
        .filter((r) => r.evidence)
        .map((r) => `${r.pk} — ${r.evidence}`)
        .join(" | ");
      return [
        `${summary.total} period(s) tracked — ${perPeriod}`,
        `${summary.completeCount} of ${summary.total} period(s) fully complete`,
        `current streak of consecutive complete periods: ${summary.streak}`,
        summary.firstIncomplete
          ? `earliest incomplete period: ${summary.firstIncomplete.pk} (so NOT every tracked period is complete)`
          : "every tracked period is complete",
        evidence
          ? `evidence provided — ${evidence}`
          : "no evidence attached to any period",
      ].join(". ");
    }
    // The generative widget — serialize its declarative field schema +
    // captured values + per-field evidence. Period-resetting COMPOSED goals
    // are graded across EVERY submitted period (each is one cycle of the
    // goal), not just the current calendar period — so a fully-documented Q1
    // counts even while the current quarter is still empty.
    case SPEC_KINDS.COMPOSED: {
      const fields = Array.isArray(spec.fields) ? spec.fields : [];
      if (fields.length === 0) return readingToText(reading);
      const composedBounds = composedCycleBounds(spec);
      const curKey = currentPeriodKey(
        spec.composed?.cadence,
        Date.now(),
        composedBounds.cycleStart,
        composedBounds.cycleEnd,
      );

      // Latest record per period (entries are ts-ascending → last write wins).
      const byPeriod = new Map();
      for (const e of list) {
        const v = e?.value;
        if (!v || typeof v !== "object") continue;
        byPeriod.set(v.periodKey ?? "__single__", v);
      }
      if (byPeriod.size === 0) return readingToText(reading);

      // Field set PER PERIOD, not one fixed list — a nested-cadence entry
      // (compound periodKey "2026-Q1::2026-W3") stores values keyed by the
      // NESTED level's field ids, not the top-level `fields` above. See
      // `fieldsForPeriodKey`. A non-nested key just gets `fields` back.
      const recComplete = (rec, pk) => {
        const recFields = fieldsForPeriodKey(spec, pk);
        const required = recFields.filter((f) => !f.optional);
        const vals = rec?.values && typeof rec.values === "object" ? rec.values : {};
        return (
          required.length > 0 &&
          required.every((f) => {
            const v = vals[f.id];
            return f.kind === "checkbox" ? v === true : v != null && v !== "";
          })
        );
      };
      const renderPeriod = (pk, rec) => {
        const recFields = fieldsForPeriodKey(spec, pk);
        const vals = rec?.values && typeof rec.values === "object" ? rec.values : {};
        const ev = rec?.evidence && typeof rec.evidence === "object" ? rec.evidence : {};
        const filled = recFields.filter((f) => {
          const v = vals[f.id];
          return f.kind === "checkbox" ? v === true : v != null && v !== "";
        }).length;
        const lines = recFields.map((f) => {
          const v = vals[f.id];
          const blank = v == null || v === "";
          const shown = blank
            ? "—"
            : f.kind === "checkbox"
              ? v
                ? "yes"
                : "no"
              : `${v}${f.unit ? ` ${f.unit}` : ""}`;
          const proof = ev[f.id] ? ` [evidence: ${ev[f.id]}]` : "";
          return `${f.label}: ${shown}${proof}`;
        });
        const tag =
          pk === "__single__" ? "record" : `${pk}${pk === curKey ? " (current period)" : ""}`;
        return `• ${tag} — ${filled}/${recFields.length} fields, ${
          recComplete(rec, pk) ? "COMPLETE" : "incomplete"
        }: ${lines.join("; ")}`;
      };

      // The cycle's OWN windows, so the summary can say where in the cycle we
      // are and can tell an in-cycle period from an orphan. A period key
      // written before the cycle's dates were edited no longer tiles the
      // cycle; it must not inflate the denominator the grader reasons about.
      const cycle = buildCycleWindows({
        entries: list,
        cadence: spec.composed?.cadence,
        now: Date.now(),
        ...composedBounds,
      });
      const cycleWindows = Array.isArray(cycle?.windows) ? cycle.windows : [];
      const inCycle = new Set(cycleWindows.map((w) => w.key));
      // "before" = ended before this tracker existed and never backfilled —
      // not a period the user owed, so not part of "elapsed".
      const elapsed = cycleWindows.filter(
        (w) => w.state !== "future" && w.state !== "current" && w.state !== "before",
      ).length;
      const trackedCount = Number.isFinite(cycle?.total) ? cycle.total : cycleWindows.length;

      // Newest period first; cap to bound the prompt for high-frequency
      // cadences (weekly/daily). Quarterly/monthly fit comfortably.
      const CAP = 8;
      const allKeys = [...byPeriod.keys()].sort().reverse();
      const keys = allKeys.filter(
        (pk) => pk === "__single__" || inCycle.size === 0 || inCycle.has(pk),
      );
      const orphanCount = allKeys.length - keys.length;
      const blocks = keys.slice(0, CAP).map((pk) => renderPeriod(pk, byPeriod.get(pk)));
      const completeCount = keys.filter((pk) => recComplete(byPeriod.get(pk), pk)).length;
      let streak = 0;
      for (const pk of keys) {
        if (recComplete(byPeriod.get(pk), pk)) streak += 1;
        else break;
      }

      // Two different measures, named as two different things. A period is
      // LOGGED when an entry exists for it (what the cadence strip counts) and
      // COMPLETE when every required field of that period holds a value.
      // Reporting only the second made a goal with 12 logged weeks read to the
      // grader as "0 periods", which is true but lands as "did nothing".
      const cadenceNoun = spec.composed?.cadence || "period";
      const head =
        `composed widget — ${keys.length} period(s) logged, of which ${completeCount} have ` +
        `every required field filled; streak of consecutive complete periods ` +
        `(newest back): ${streak}.` +
        (cycleWindows.length
          ? ` Cycle progress: ${elapsed} of ${trackedCount} ${cadenceNoun} window(s) ` +
            `have elapsed, so the cycle is ` +
            `${elapsed >= trackedCount ? "COMPLETE" : "STILL RUNNING"}.` +
            (cycle.beforeCount > 0
              ? ` ${cycle.beforeCount} earlier window(s) ended before this tracker was created — ` +
                `optional backfill, NOT missed periods; do not count them against the user.`
              : "")
          : "") +
        ` Judge the achievement tier across the periods below. Tiers that describe a single ` +
        `cycle (e.g. "achieved") are met when the most recent LOGGED period satisfies them ` +
        `— ignore not-yet-started future periods. Tiers that say "every period" require ALL ` +
        `logged periods to satisfy them.` +
        (orphanCount > 0
          ? ` Ignoring ${orphanCount} entr(ies) whose period no longer falls inside the cycle ` +
            `(its dates were edited after they were written).`
          : "") +
        (keys.length > CAP ? ` Showing the ${CAP} most recent of ${keys.length} periods.` : "");
      return [head, ...blocks].join("\n");
    }
    case SPEC_KINDS.COUNTER: {
      const sum = list.reduce((s, e) => s + (Number(e?.value) || 0), 0);
      return `current total: ${sum}`;
    }
    case SPEC_KINDS.SCALE: {
      const v =
        latest && Number.isFinite(Number(latest.value))
          ? Number(latest.value)
          : null;
      return v == null ? readingToText(reading) : `latest rating: ${v} of 5`;
    }
    // A date log is a list of dates. Reporting only how many there were left
    // the grader unable to judge any tier that talks about WHEN — "within 48
    // hours", "every month", "before the quarter closed" — which is most of
    // the reason a date gets logged at all.
    case SPEC_KINDS.DATE_LOG: {
      if (list.length === 0) return "no dates logged";
      const CAP = 12;
      const dates = list
        .slice(-CAP)
        .reverse()
        .map((e) => {
          // The widget appends an ISO string; older/other writers may have
          // left an epoch or an object. Render the calendar day in every case,
          // since that is the unit every date-shaped tier is written in.
          const raw = e?.value;
          let stamp = "?";
          if (typeof raw === "string") stamp = raw.slice(0, 10);
          else if (Number.isFinite(Number(raw)) && raw !== null && raw !== "")
            stamp = new Date(Number(raw)).toISOString().slice(0, 10);
          else if (raw && typeof raw === "object")
            stamp = proseLine(raw.date, 10) || proseLine(raw.label, 40) || "?";
          const label = raw && typeof raw === "object" ? proseLine(raw.label, 80) : "";
          return `• ${stamp}${label && label !== stamp ? ` — ${label}` : ""}`;
        });
      return [
        `${list.length} date(s) logged${list.length > CAP ? `; showing the ${CAP} most recent` : ""}:`,
        ...dates,
      ].join("\n");
    }
    case SPEC_KINDS.INCIDENT_LOG: {
      const unit = spec.manual?.unit || "minutes";
      const target = spec.manual?.target;
      const period = target?.period || spec.manual?.cadence;
      const windowed = filterByPeriod(list, period);
      const defects = windowed.filter(isDefectEntry);

      // Duration mode (SLA downtime budget) — keep the lean downtime summary.
      if (inferIncidentMode(unit) !== "count") {
        const downtime = defects.reduce(
          (s, e) => s + (Number(e.value?.downtime) || 0),
          0,
        );
        const budget = target?.value;
        return [
          `${defects.length} incident(s) logged${period ? ` this ${period}` : ""}`,
          downtime ? `total downtime ${downtime} min` : "no downtime recorded",
          Number.isFinite(budget)
            ? `budget ${target.op || "<="} ${budget} ${unit}${period ? ` / ${period}` : ""} — ${downtime <= budget ? "within" : "OVER"} budget`
            : null,
        ]
          .filter(Boolean)
          .join("; ");
      }

      // Defect / count mode — emit the RATE, severity split, per-defect
      // documentation coverage, and preventive-action status, so the grader
      // can actually judge "≤X% AND documented AND preventive closed" criteria
      // instead of defaulting to "not achieved" for want of a rate. Deliverables
      // is a persistent scalar over ALL entries (not windowed) so it can't age
      // out from under the defects it divides.
      const deliverables = latestDeliverables(list);
      const s = summarizeDefects(defects);
      const rate = defectRatePct(defects.length, deliverables);
      if (defects.length === 0 && deliverables == null) {
        // Nothing in the current window and no denominator. This exactly mirrors
        // !incidentHasCurrentData, so hasAnyData is false and the effect defers
        // to AWAITING — this string is only the cache-key basis, never graded.
        return `no ${unit} logged${period ? ` this ${period}` : ""} and no deliverables recorded — nothing to grade yet`;
      }
      const lines = [
        rate != null
          ? `defect rate: ${defects.length} ${unit} / ${deliverables} deliverables = ${rate}%${period ? ` this ${period}` : ""}`
          : `${defects.length} ${unit} logged${period ? ` this ${period}` : ""}; deliverables not recorded, so a defect RATE cannot be computed (assume the count is the whole picture)`,
      ];
      const budget = target?.value;
      if (Number.isFinite(budget)) {
        lines.push(
          `count vs budget: ${defects.length} of ${target.op || "<="} ${budget} ${unit}${period ? ` / ${period}` : ""}`,
        );
      }
      lines.push(
        `severity: ${s.major} major/critical (P1/P2), ${s.minor} minor (P3/P4)`,
      );
      lines.push(
        defects.length > 0
          ? `documentation: ${s.withRca}/${defects.length} have a documented root-cause analysis, ${s.withAction}/${defects.length} have a corrective/preventive action${s.fullyDocumented ? " — every defect is fully documented" : ""}`
          : "documentation: n/a (no defects this period)",
      );
      lines.push(
        defects.length > 0
          ? `preventive actions: ${s.preventiveClosed} closed, ${s.preventiveOpen} still open`
          : "preventive actions: none needed",
      );
      // Timeliness. "Write-up within 48 hours" and "restored within 2 hours"
      // are timestamp subtractions, not judgements about prose, so give the
      // grader the arithmetic rather than asking it to infer promptness from
      // whether a root cause exists. Unmeasured is stated separately from
      // breached, so a missing timestamp never reads as a missed deadline.
      const t = summarizeTimeliness(defects, {
        writeUpWithinHours: spec.manual?.writeUpWithinHours,
        restoreWithinMinutes: spec.manual?.restoreWithinMinutes,
      });
      if (t.hasWriteUpCeiling && defects.length > 0) {
        lines.push(
          t.writeUpMeasured > 0
            ? `write-up timeliness: ${t.writeUpWithin}/${t.writeUpMeasured} published within ` +
              `${t.writeUpCeiling}h of resolution (median ${t.medianWriteUpHours}h` +
              (t.slowestWriteUp ? `, slowest ${Math.round(t.slowestWriteUp.hours)}h` : "") +
              `)${
                t.writeUpUnmeasured > 0
                  ? `; ${t.writeUpUnmeasured} incident(s) UNMEASURED — no resolved/published ` +
                    `timestamp was recorded, so treat those as unknown, NOT as late`
                  : ""
              }`
            : `write-up timeliness: NOT MEASURABLE — none of the ${defects.length} incident(s) ` +
              `carry both a resolved and a published timestamp. Do not infer lateness from this`,
        );
      }
      if (t.hasRestoreCeiling && defects.length > 0) {
        lines.push(
          t.restoreMeasured > 0
            ? `restoration: ${t.restoreWithin}/${t.restoreMeasured} restored within ` +
              `${t.restoreCeiling} min${
                t.restoreUnmeasured > 0
                  ? `; ${t.restoreUnmeasured} incident(s) have no duration recorded, so are unknown rather than late`
                  : ""
              }`
            : `restoration: NOT MEASURABLE — no incident carries a duration`,
        );
      }
      const CAP = 10;
      const detail = defects
        .slice(-CAP)
        .reverse()
        .map((e) => {
          const v = e.value || {};
          // The written root cause and corrective action USED to collapse to
          // "root cause: yes/no" here. A tier that asks for a *documented*
          // root cause is asking about the writing, not about the flag, so
          // the grader was being asked to judge prose it could not see.
          const rca = proseLine(v.rca) || (proseLine(v.link) ? `see ${proseLine(v.link, 120)}` : "");
          const action = proseLine(v.action);
          const head = `${v.severity || "?"}${Number.isFinite(v.downtime) ? ` ${v.downtime}m` : ""}`;
          const parts = [
            rca ? `root cause: ${rca}` : "root cause: NOT DOCUMENTED",
            action ? `corrective action: ${action}` : "corrective action: NOT DOCUMENTED",
            `preventive: ${v.preventive || "—"}`,
          ];
          return `• ${head} — ${parts.join("; ")}`;
        });
      if (detail.length) {
        lines.push("per-defect:", ...detail);
      }
      return lines.join("\n");
    }
    case SPEC_KINDS.BEFORE_AFTER: {
      const b = Number(latest?.value?.baseline);
      const c = Number(latest?.value?.current);
      if (!Number.isFinite(b) && !Number.isFinite(c)) return readingToText(reading);
      return `baseline ${Number.isFinite(b) ? b : "?"} → current ${Number.isFinite(c) ? c : "?"}`;
    }
    // The reflection widget stores prose and nothing else, so counting the
    // entries and discarding the text handed the grader a goal with, by
    // construction, zero gradeable content. It then graded the count.
    case SPEC_KINDS.FREE_TEXT: {
      if (list.length === 0) return "no reflections logged";
      const CAP = 6;
      const reflections = list
        .slice(-CAP)
        .reverse()
        .map((e) => {
          const raw = e?.value;
          const text = proseLine(typeof raw === "string" ? raw : raw?.text, 600);
          const ts = Number(e?.ts);
          const when =
            Number.isFinite(ts) && ts > 0 ? new Date(ts).toISOString().slice(0, 10) : null;
          return text ? `• ${when ? `${when} — ` : ""}${text}` : null;
        })
        .filter(Boolean);
      if (reflections.length === 0) return `${list.length} reflection(s) logged, all empty`;
      return [
        `${list.length} reflection(s) logged${
          list.length > CAP ? `; showing the ${CAP} most recent` : ""
        }:`,
        ...reflections,
      ].join("\n");
    }
    default:
      // AUTO widgets (merged/turnaround/linkage/first-pass/…) + CODE_RUBRIC:
      // prefer the value the MOUNTED widget just published (fresh, and present
      // before any snapshot is captured); fall back to the snapshot reading.
      return liveReadingToText(liveReading) || readingToText(reading);
  }
}

/**
 * Build the "current data" prose for grading ONE cadence window on its own —
 * e.g. just Q1, independent of every other submitted quarter — rather than
 * the whole-goal pooled-across-all-periods summary `buildCurrentData`
 * returns. Same tier criteria, narrower data: the grader sees only what was
 * submitted for this one window.
 *
 * COMPOSED and RECURRING_MILESTONE store one record PER periodKey, so those
 * get a dedicated single-period render (reusing the same per-field / per-item
 * line format the whole-goal summary uses, so the two verdicts are legible
 * side by side). Every other widget kind writes plain timestamped entries —
 * for those, filtering `entries` to the window's [start, end) range and
 * re-running the existing whole-goal renderer naturally scopes it, since
 * every one of those cases derives its summary directly from the entry list.
 */
function buildWindowCurrentData(spec, entries, periodKey, windowStart, windowEnd) {
  const widget = spec?.widget;
  const list = Array.isArray(entries) ? entries : [];

  if (widget === SPEC_KINDS.COMPOSED) {
    const fields = fieldsForPeriodKey(spec, periodKey);
    if (fields.length === 0) return "";
    let rec = null;
    for (const e of list) {
      const v = e?.value;
      if (v && typeof v === "object" && (v.periodKey ?? "__single__") === periodKey) rec = v;
    }
    if (!rec) return "no data submitted for this window yet";
    const vals = rec.values && typeof rec.values === "object" ? rec.values : {};
    const ev = rec.evidence && typeof rec.evidence === "object" ? rec.evidence : {};
    const filled = fields.filter((f) => {
      const v = vals[f.id];
      return f.kind === "checkbox" ? v === true : v != null && v !== "";
    }).length;
    const required = fields.filter((f) => !f.optional);
    const complete =
      required.length > 0 &&
      required.every((f) => {
        const v = vals[f.id];
        return f.kind === "checkbox" ? v === true : v != null && v !== "";
      });
    const lines = fields.map((f) => {
      const v = vals[f.id];
      const blank = v == null || v === "";
      const shown = blank
        ? "—"
        : f.kind === "checkbox"
          ? v
            ? "yes"
            : "no"
          : `${v}${f.unit ? ` ${f.unit}` : ""}`;
      const proof = ev[f.id] ? ` [evidence: ${ev[f.id]}]` : "";
      return `${f.label}: ${shown}${proof}`;
    });
    return [
      `this window only — ${filled}/${fields.length} fields, ${complete ? "COMPLETE" : "incomplete"}`,
      lines.join("; "),
    ].join(". ");
  }

  if (widget === SPEC_KINDS.RECURRING_MILESTONE) {
    let latest = null;
    for (const e of list) {
      if (e?.value?.periodKey === periodKey) latest = e;
    }
    const items = Array.isArray(latest?.value?.items) ? latest.value.items : [];
    if (items.length === 0) return "no data submitted for this window yet";
    const done = items.filter((it) => it && it.done).length;
    const total = items.length;
    const pct = Math.round((done / total) * 100);
    const open = items.filter((it) => it && !it.done).map((it) => it.label).filter(Boolean);
    const evidence = evidenceLines(items);
    return [
      `this window only — ${done}/${total} checklist items complete (${pct}%)`,
      open.length ? `incomplete: ${open.slice(0, 8).join("; ")}` : "all items complete",
      evidence ? `evidence provided — ${evidence}` : "no evidence attached",
    ].join("; ");
  }

  // Generic entries: scope to this window's timestamp range, then reuse the
  // whole-goal renderer — it derives its summary purely from the entry list.
  const hasBounds = Number.isFinite(windowStart) && Number.isFinite(windowEnd);
  const windowed = hasBounds
    ? list.filter((e) => Number.isFinite(e?.ts) && e.ts >= windowStart && e.ts < windowEnd)
    : list;
  if (windowed.length === 0) return "no data submitted for this window yet";
  return buildCurrentData(spec, windowed, null, null);
}

/**
 * Serialize an AUTO / CI-CD / rubric widget's published live reading — the
 * normalized { value: <string>, statusLabel } shape (NOT the scorecard
 * { score } shape) — into grader-friendly prose. Empty string when nothing
 * usable was published, so buildCurrentData falls through to the snapshot.
 */
function liveReadingToText(live) {
  if (!live || typeof live !== "object") return "";
  if (typeof live.value !== "string" || !live.value.trim()) return "";
  const status =
    typeof live.statusLabel === "string" && live.statusLabel.trim()
      ? ` — ${live.statusLabel.trim()}`
      : "";
  const head = `current reading: ${live.value.trim()}${status}`;
  const how = provenanceToText(live.provenance);
  return how ? `${head}\n${how}` : head;
}

/**
 * How the number was arrived at, in the grader's own terms.
 *
 * The widget has always shown this as a chip; the grader never saw it. An
 * AUTO metric computed from a capped sample was being graded as though it
 * were a census, which is the difference between "your median cycle time is
 * 18 days" and "the 50 most recently updated tickets have an 18-day median,
 * and anything resolved over 90 days ago was excluded".
 */
function provenanceToText(p) {
  if (!p || typeof p !== "object") return "";
  const bits = [];
  if (Number.isFinite(p.sample)) {
    bits.push(`computed from ${p.sample} ${p.unit || "row(s)"}`);
  }
  if (p.window) bits.push(`covering ${p.window}`);
  if (p.truncated) {
    bits.push(
      `PARTIAL — a fetch cap was hit, so this is a sample rather than the full population${
        p.note ? ` (${proseLine(p.note, 160)})` : ""
      }. Judge it as a sample: do not treat a shortfall as proven`,
    );
  }
  if (bits.length === 0) return "";
  return `how this number was measured: ${bits.join("; ")}.`;
}

/**
 * Serialize a SCORECARD's published live reading into grader-friendly prose:
 * the composite score plus one line per component (value, target, score,
 * weight). Empty string when nothing was published yet.
 */
function liveScorecardToText(live) {
  if (!live || typeof live !== "object") return "";
  const bits = [];
  if (Number.isFinite(live.score)) {
    bits.push(
      `composite score: ${live.score}%${live.aggregate ? ` (${live.aggregate})` : ""}`,
    );
  }
  if (Number.isFinite(live.pass) && Number.isFinite(live.total) && live.total > 0) {
    bits.push(`${live.pass}/${live.total} components on target`);
  }
  const comps = Array.isArray(live.components) ? live.components : [];
  const lines = comps.map((c) => {
    const parts = [
      `${c?.label || "component"}: ${c?.value == null ? "no data" : `${c.value}${c.unit || ""}`}`,
    ];
    if (c?.target && c.target.value != null) {
      parts.push(`target ${c.target.op || ">="} ${c.target.value}`);
    }
    if (c?.score != null) parts.push(`score ${c.score}%`);
    if (Number.isFinite(c?.weight)) parts.push(`weight ${c.weight}`);
    return parts.join(", ");
  });
  if (lines.length) bits.push(`components — ${lines.join("; ")}`);
  return bits.length ? `scorecard (live) — ${bits.join("; ")}` : "";
}

/**
 * Render the evidence a user attached to checklist items as a compact
 * "label: proof" string for the grader. Empty when no item carries evidence.
 * This is what lets the grader credit "documented" criteria against real
 * proof (a note, link, or measured value) instead of a bare checkbox.
 */
function evidenceLines(items) {
  if (!Array.isArray(items)) return "";
  return items
    .filter((it) => it && typeof it.evidence === "string" && it.evidence.trim())
    .map((it) => `${it.label}: ${proseLine(it.evidence)}`)
    .slice(0, 8)
    .join("; ");
}

/**
 * One line of somebody's prose, whitespace-collapsed and capped.
 *
 * Every piece of written evidence below goes through here, because the prompt
 * has a budget and a single pasted post-mortem would otherwise crowd out the
 * numbers. Capped rather than dropped: a truncated root cause still tells the
 * grader a root cause was written, which "no" did not.
 */
function proseLine(s, cap = 240) {
  const t = typeof s === "string" ? s.trim().replace(/\s+/g, " ") : "";
  if (!t) return "";
  return t.length > cap ? `${t.slice(0, cap - 1)}…` : t;
}

/**
 * The notes people type alongside their readings.
 *
 * These were captured, stored, and rendered into the markdown/PDF export —
 * and never reached the grader, which judged the bare number. A note is
 * routinely the only place the WHY is recorded ("missed the window because
 * the vendor SDK regressed; refiled as INFRA-812"), so withholding it from
 * the grader while showing it to the manager had the two reading the same
 * goal off different facts.
 *
 * Newest first, because if the cap bites, recent context is the context
 * worth keeping.
 */
function noteLines(entries, cap = 6) {
  const list = Array.isArray(entries) ? entries : [];
  const out = [];
  for (let i = list.length - 1; i >= 0 && out.length < cap; i -= 1) {
    const text = proseLine(list[i]?.note);
    if (!text) continue;
    const ts = Number(list[i]?.ts);
    const when = Number.isFinite(ts) && ts > 0 ? new Date(ts).toISOString().slice(0, 10) : null;
    out.push(when ? `${when} — ${text}` : text);
  }
  return out;
}

/**
 * Aggregate a RECURRING_MILESTONE's entries across ALL periods so the grader
 * can judge "every period" criteria + streaks — not just the latest quarter.
 *
 * Each toggle appends a `{ periodKey, items }` entry; entries are ts-ascending,
 * so the LAST entry for a given periodKey is that period's current state.
 * Returns per-period completion, count complete, the earliest incomplete
 * period, and the current streak of consecutive complete periods (newest back).
 */
function recurringMilestoneSummary(entries) {
  const list = Array.isArray(entries) ? entries : [];
  const byPeriod = new Map();
  for (const e of list) {
    const pk = e?.value?.periodKey;
    if (!pk) continue;
    byPeriod.set(pk, e); // ts-ascending → later write wins = current state
  }
  if (byPeriod.size === 0) return null;

  const rows = [...byPeriod.keys()]
    .sort() // periodKeys (e.g. "2026-Q1" < "2026-Q2") sort chronologically
    .map((pk) => {
      const items = Array.isArray(byPeriod.get(pk)?.value?.items)
        ? byPeriod.get(pk).value.items
        : [];
      const total = items.length;
      const done = items.filter((it) => it && it.done).length;
      const open = items
        .filter((it) => it && !it.done)
        .map((it) => it.label)
        .filter(Boolean);
      return {
        pk,
        done,
        total,
        complete: total > 0 && done === total,
        open,
        evidence: evidenceLines(items),
      };
    });

  let streak = 0;
  for (let i = rows.length - 1; i >= 0; i -= 1) {
    if (rows[i].complete) streak += 1;
    else break;
  }

  return {
    rows,
    total: rows.length,
    completeCount: rows.filter((r) => r.complete).length,
    firstIncomplete: rows.find((r) => !r.complete) || null,
    streak,
  };
}

/** Render the goal's context answers as "- prompt: answer" lines for the grader. */
function contextToText(spec, answers) {
  const questions = spec?.context?.questions || [];
  if (questions.length === 0 || !answers || typeof answers !== "object") {
    return "";
  }
  const lines = [];
  for (const q of questions) {
    const a = answers[q.id];
    if (a == null) continue;
    const text = Array.isArray(a)
      ? a.map((s) => String(s).trim()).filter(Boolean).join("; ")
      : String(a).trim();
    if (text) lines.push(`- ${q.prompt}: ${text}`);
  }
  return lines.join("\n");
}

/** Local calendar day stamp ("YYYY-MM-DD"), used to throttle AI re-grades to
 *  at most once per day per goal. Local (not UTC) so the daily refresh lines
 *  up with the user's "first login of the day", not a UTC rollover. */
function localDayStamp(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function useGoalTier(goalId, spec) {
  // Re-render when a verdict lands in the store. Captured (not discarded):
  // the grading effect below depends on it, so a verdict landing under a
  // STALE key (the in-flight call's key changed again before it resolved)
  // re-fires the effect instead of wedging in "loading" forever — the
  // in-flight guard in gradeGoalTier() had silently dropped that retry.
  const tiersTick = useSyncExternalStore(
    subscribeGoalTiers,
    getGoalTiersSnapshot,
    getGoalTiersServerSnapshot,
  );
  // Manager verdicts are authoritative — they outrank the AI cache. Subscribe
  // so a hydrated/updated grade re-renders, then read this goal's verdict.
  useSyncExternalStore(
    subscribeManagerVerdicts,
    getManagerVerdictsSnapshot,
    getManagerVerdictsServerSnapshot,
  );
  const managerVerdict = readManagerVerdict(goalId);
  // A manager tier POLICY (criteria text, authored by Goal Code) outranks
  // the goal's own spec.tiers when set — independent of the manager VERDICT
  // above, which outranks everything as a final grade. Subscribe so a
  // hydrated/updated policy re-renders.
  useSyncExternalStore(
    subscribeTierPolicies,
    getTierPoliciesSnapshot,
    getTierPoliciesServerSnapshot,
  );
  const tierPolicy = readTierPolicy(goalId);
  // One-shot: seed the local caches from the durable server stores so a fresh
  // device / cleared localStorage doesn't re-grade unchanged goals. Self-guarded
  // — every mounted badge calls it, but only the first request goes out.
  useEffect(() => {
    hydrateGoalTiers();
    hydrateManagerVerdicts();
    hydrateTierPolicies();
  }, []);
  const { snapshots } = useSnapshots();
  const { entries } = useGoalInputs(goalId);
  // useGoalInputs subscribes to the inputs store tick, so this re-reads on
  // hydration — used below to defer grading until the live data is loaded.
  const inputsHydrated = getInputsState().fetched;
  const isScorecard = spec?.widget === SPEC_KINDS.SCORECARD;
  // The whole-cycle ladder: manager-authored FINAL criteria (by Goal Code)
  // outrank the goal's own AI-extracted/self-authored spec.tiers when set.
  const finalLadder = resolveLadders(spec, tierPolicy);
  const tiers = finalLadder.final;
  const tierGoverned = finalLadder.finalGoverned;
  // The classifier's contract is to never emit tierScale for SCORECARD (it's
  // graded qualitatively — the AI reads the composite + component readings
  // as prose). Enforced here too, defensively: liveReading.score is a "%
  // of targets attained" composite (always higher-is-better, 0-100), but
  // tierScale.direction/units describe an arbitrary metric — if a
  // misbehaving classifier response ever slipped a tierScale onto a
  // SCORECARD spec, gradeNumericTier would compare the composite against
  // the wrong-unit thresholds (or flip pass/fail under direction:"lower").
  const tierScale = isScorecard ? null : spec?.tierScale || null;

  // Cadence consistency — of the DUE periods (elapsed, not future/in-progress),
  // how many did the user log or settle? Feeds the deterministic tier cap in the
  // return so a qualitative cadence goal can't claim a high tier off one strong
  // period while skipping the rest. Settled ("nothing to report") locks count as
  // satisfied, so subscribe to the locks tick to recompute when one lands.
  const lockTick = useGoalLocks();
  const cadence = isSingleRecordWidget(spec?.widget) ? null : specCadence(spec);
  const consistency = useMemo(() => {
    if (!cadence) return null;
    const prefix = `${goalId}::`;
    const all = readLocks();
    const lockedKeys = new Set();
    for (const k of Object.keys(all)) {
      if (all[k] && k.startsWith(prefix)) lockedKeys.add(k.slice(prefix.length));
    }
    const cycle = buildCycleWindows({
      entries,
      cadence,
      now: Date.now(),
      lockedKeys,
      ...composedCycleBounds(spec),
    });
    return cadenceConsistency(cycle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cadence, goalId, entries, lockTick, spec]);

  const latestSnapshot = useMemo(
    () => latestReadingFor(snapshots, goalId),
    [snapshots, goalId],
  );

  // Live reading published by the widget itself (SCORECARD) — fresher than
  // any snapshot, and the only view of component data the hook can't
  // recompute. Subscribing means a component change re-derives the cache
  // key below, which is what re-triggers grading.
  //
  // Gated on isScorecard: the store is never cleared when a goal is
  // reclassified to a different widget kind (nothing but a mounted
  // ScorecardWidget ever calls publishGoalLiveReading), so an unguarded
  // read would let a stale composite score hijack a differently-typed
  // widget's grading — e.g. a leftover 85% "achieving" a COUNTER goal's
  // "role model" tier against zero real entries.
  const liveTick = useSyncExternalStore(
    subscribeGoalLiveReadings,
    getGoalLiveReadingsSnapshot,
    getGoalLiveReadingsServerSnapshot,
  );
  const { live: liveReading, snapshot: snapReading } = useMemo(() => {
    const live = readGoalLiveReading(goalId);
    // Accept the reading ONLY when it was published for the CURRENT widget kind.
    // The store is never cleared on reclassification, so a goal that used to be
    // a different widget can still hold a stale foreign-kind reading under its
    // id; the widget-match guard rejects it (mirrors Evidence's fromLiveReading).
    // This is what lets AUTO widgets (first-pass rate, merged count, linkage, …)
    // grade on the value the MOUNTED widget computes — instead of "awaiting data"
    // until a snapshot is captured (a fresh setup has none).
    return currentReadings(spec, live?.widget === spec?.widget ? live : null, latestSnapshot);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spec?.widget, goalId, liveTick, latestSnapshot]);

  // W1: the single numeric reading the widget is graded on, when a numeric
  // ladder (tierScale) exists. Null for qualitative widgets / no data yet.
  // A published live score outranks the (possibly stale) snapshot reading.
  const reading = useMemo(() => {
    if (!tierScale) return null;
    if (liveReading && Number.isFinite(liveReading.score)) {
      return { value: liveReading.score, unit: liveReading.unit || "%" };
    }
    return numericReadingFor(spec, entries, snapReading);
  }, [tierScale, spec, entries, snapReading, liveReading]);
  // INCIDENT_LOG grades the CURRENT cadence period (buildCurrentData windows to
  // it), so "has data" must mean "has a current-period reading" — otherwise at a
  // period rollover, out-of-window entries keep this true and the grader scores
  // the empty window (a spurious verdict) instead of deferring, diverging from
  // Evidence which shows "no data". It shares the exact predicate the reader
  // uses, and deliberately ignores snap/live: captureGoalReadings has no
  // INCIDENT_LOG case (snapReading is never legitimately set for it) and
  // liveReading is scorecard-only, so OR-ing them could only let a stale reading
  // left by a reclassified goal inflate the gate.
  // DEFECT_RATE and RESTORE_TIME are read, not logged: the only entry they can
  // hold is a disputed match, which is not evidence that anything was measured.
  const isMeasuredOnly = spec?.widget === SPEC_KINDS.DEFECT_RATE || spec?.widget === SPEC_KINDS.RESTORE_TIME;
  // `incomplete`: the widget has a number but not all the data behind it, so
  // grading it could reward what is missing. It waits, like having no data.
  const hasAnyData = liveReading?.incomplete
    ? false
    : isMeasuredOnly
    ? liveReading != null || Number.isFinite(snapReading?.cumulative)
    : spec?.widget === SPEC_KINDS.INCIDENT_LOG
      ? incidentHasCurrentData(spec, entries)
      : (Array.isArray(entries) && entries.length > 0) ||
        snapReading != null ||
        liveReading != null;

  // The user's own definitions (context answers) — fed into the AI grader
  // so it judges qualitative goals against the user's truth, not a guess.
  const { answers: contextAnswers } = useGoalContext(goalId);

  // Readiness gate — a goal still in "define before tracking" (or flagged
  // untrackable / delegated) is not graded at all: the criteria may be about
  // to change (saving answers can re-scope the goal or swap the widget), and
  // any existing entries predate the user's definitions.
  const contextComplete = useIsContextComplete(spec);
  const needsSetup = specNeedsSetup(spec, contextComplete);

  // The files attached to this goal. Uploaded evidence was stored faithfully
  // and shown to nobody who mattered: not the grader, not the export, not the
  // frozen packet. `files === null` means the fetch has not resolved, which is
  // deliberately distinct from an empty list — a goal must not be graded as
  // unevidenced merely because a request is still in flight.
  const { files: evidenceFiles } = useEvidenceManifest(goalId);

  // Evidence freshness per period. Opt-in, so a goal that never asked for
  // evidence is completely unaffected. Where it IS asked for, a period with
  // no proof behind it used to be silent: the strip read complete, the number
  // was there, and the hole only surfaced as a verdict months later.
  const evidenceSummary = useMemo(() => {
    if (!requiresEvidence(spec)) return null;
    const now = Date.now();
    const cycle = buildCycleWindows({
      entries,
      cadence: specCadence(spec),
      now,
      ...composedCycleBounds(spec),
    });
    return cycleEvidence(cycle, { spec, files: evidenceFiles, now });
  }, [spec, entries, evidenceFiles]);

  // Prose summary the AI grader sees (qualitative fallback path only).
  const currentData = useMemo(() => {
    const base = buildCurrentData(spec, entries, snapReading, liveReading);
    const manifest = evidenceManifestToText(evidenceFiles);
    const ctx = contextToText(spec, contextAnswers);
    return [
      base,
      manifest || null,
      cycleEvidenceToText(evidenceSummary) || null,
      ctx ? `User's definitions (authoritative):\n${ctx}` : null,
    ]
      .filter(Boolean)
      .join("\n\n");
  }, [spec, entries, snapReading, liveReading, contextAnswers, evidenceFiles, evidenceSummary]);

  // Cache key busts ONLY when what the verdict depends on changes: tiers, the
  // graded prose, the numeric ladder, and the numeric value. Deliberately NOT
  // time-based — a verdict is a pure function of this data, so re-grading "once
  // a day" just spends an AI call to recompute the same answer. It re-grades on
  // the next data change; the cadence-consistency cap + numeric grades already
  // recompute live on read, so nothing time-sensitive is lost.
  const key = useMemo(() => {
    if (!tiers && !tierScale) return null;
    const basis =
      JSON.stringify(tiers) +
      "|" +
      currentData +
      "|" +
      JSON.stringify(tierScale) +
      "|" +
      (reading ? String(reading.value) : "");
    return hashStr(basis);
  }, [tiers, currentData, tierScale, reading]);

  // The grading BASIS — the tier criteria + numeric ladder, WITHOUT the live
  // data. A qualitative verdict stays valid as long as this is unchanged, so a
  // data change no longer invalidates it (and no longer triggers a re-grade).
  // The expensive AI re-grade is throttled to once/day + manual; see the effect.
  const criteriaKey = useMemo(() => {
    if (!tiers && !tierScale) return null;
    return hashStr(JSON.stringify(tiers) + "|" + JSON.stringify(tierScale));
  }, [tiers, tierScale]);

  useEffect(() => {
    if (!goalId || !key) return;
    if (!tiers && !tierScale) return;
    if (!inputsHydrated) return;
    if (needsSetup) return; // not ready — don't grade (and don't spend an AI call)
    if (managerVerdict) return; // manager grade is authoritative — skip AI grading

    // 1. Deterministic numeric grade — compare reading to thresholds, no AI.
    //    Instant, free, always consistent with the displayed number.
    if (tierScale && reading) {
      const verdict = gradeNumericTier(reading.value, tierScale);
      if (verdict) {
        setGoalTierVerdict(goalId, verdict, key, criteriaKey);
        return;
      }
    }
    // 2. Nothing usable to grade yet → "awaiting data" (don't spend an AI
    //    call grading emptiness, which is what produced "can't rank"). NB: no
    //    gradedDay stamp here, so the first REAL grade still fires the moment
    //    data arrives — even later the same day.
    if (!hasAnyData || (tierScale && !reading && !tiers)) {
      setGoalTierVerdict(goalId, AWAITING_VERDICT, key, criteriaKey);
      return;
    }
    // 3. Qualitative widget → AI grader, THROTTLED. A verdict is a pure
    //    function of (criteria, data), so re-grade ONLY when the basis really
    //    changes: the first grade, any criteria edit / re-analyze, or — at most
    //    once per local day — a data change since the last grade. In-day data
    //    changes are deferred to the next day's first view (or the manual
    //    "re-grade" button) instead of spending an AI call on every change.
    if (tiers) {
      const stored = readGoalTier(goalId);
      const today = localDayStamp();
      const criteriaChanged = !stored || stored.criteriaKey !== criteriaKey;
      const dataChanged = !stored || stored.key !== key;
      const gradedToday = !!stored && stored.gradedDay === today;
      // F9 G1.3 — an EXPLICIT fill (marked by useTierFillFeedback's
      // debounced settle) bypasses the once-per-day throttle, but keeps
      // the dataChanged gate: a no-op re-submit stays free, and passive
      // AUTO drift still respects the daily budget. `force` rides along
      // because the store's own same-day short-circuit (criteriaKey +
      // gradedDay) would otherwise swallow the fill re-grade; the
      // server's tierHash cache still dedupes identical data.
      const fillIntent = peekFillIntent(goalId);
      if (criteriaChanged || (fillIntent ? dataChanged : (!gradedToday && dataChanged))) {
        if (fillIntent) consumeFillIntent(goalId);
        void gradeGoalTier({
          goalId,
          goalTitle: spec?.title,
          tiers,
          currentData,
          key,
          criteriaKey,
          gradedDay: today,
          force: fillIntent || undefined,
        });
      } else if (fillIntent && !dataChanged) {
        // No-op fill — nothing to grade; drop the intent so it can't
        // force a later passive re-render.
        consumeFillIntent(goalId);
      }
    } else {
      setGoalTierVerdict(goalId, AWAITING_VERDICT, key, criteriaKey);
    }
    // tiersTick: re-check after ANY verdict lands so a dropped retry isn't
    // permanent — the throttle gate above makes the extra re-checks cheap
    // no-ops once the goal is graded for the day.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [goalId, key, criteriaKey, inputsHydrated, needsSetup, tiersTick, managerVerdict]);

  // One reading, one tier: mirror the DISPLAYED whole-goal tier into the
  // durable server store so the manager's board and a fresh device read
  // the same number the badge shows.
  //   - numeric-ladder goals: their deterministic grade was never
  //     server-persisted at all (localStorage-only), so every
  //     COUNTER/SCALE/DATE_LOG/tierScale goal was invisible to the
  //     manager and blank after a re-login.
  //   - qualitative goals: the AI path persists the RAW verdict; when
  //     the consistency cap bites, push the capped tier over it so the
  //     stored row can't contradict the badge. (When the cap later
  //     un-bites, the next data-change/daily re-grade rewrites the row
  //     with the raw verdict — a brief stale-capped window we accept
  //     over guessing at server state.)
  // persistDisplayedVerdict dedupes per (tier, hash, source), so this
  // effect is cheap on re-renders.
  useEffect(() => {
    if (!goalId || !key || needsSetup || managerVerdict) return;
    const stored = readGoalTier(goalId);
    if (!stored || stored.awaiting || stored.pendingSetup || !stored.tier) return;
    const valid = tierScale
      ? stored.key === key
      : stored.criteriaKey === criteriaKey;
    if (!valid) return;
    if (tierScale) {
      persistDisplayedVerdict(goalId, null, stored, key, "numeric");
      return;
    }
    if (tiers) {
      const capped = capVerdictByConsistency(stored, consistency, cadence);
      if (capped && capped.tier !== stored.tier) {
        persistDisplayedVerdict(goalId, null, capped, key, "capped");
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [goalId, key, criteriaKey, needsSetup, managerVerdict, tiersTick, lockTick, consistency, cadence, tierScale, tiers]);

  // F9 G0.3 — the correctness core (R1): diff the DISPLAYED tier (the
  // capped verdict every badge/ladder renders — or the manager's, which
  // overrides everything) against the last displayed tier THIS instance
  // observed, and record a transition only on a real change. Diffing the
  // raw verdict instead would both miss cap-uncap moves (a filled period
  // lifting the cap is a real, earned, zero-AI-cost move — BR-8) and
  // falsely fire when the cap absorbs a raw change (R1's failure mode:
  // a celebration claiming a rung the badge doesn't show).
  //
  // The ref starts undefined, so a hydration seed / first mount records
  // nothing (R3 — tierDelta treats undefined as "never observed"). The
  // transitions store idempotently absorbs the double-mounted hook
  // (ladder + stepper) racing to record the same move (G1.5).
  const prevDisplayedRef = useRef({ goalId: null, tier: undefined });
  useEffect(() => {
    if (!goalId) return;
    if (prevDisplayedRef.current.goalId !== goalId) {
      prevDisplayedRef.current = { goalId, tier: undefined };
    }
    if (needsSetup) return;
    let displayed;
    if (managerVerdict?.tier) {
      displayed = managerVerdict.tier;
    } else {
      const stored = readGoalTier(goalId);
      const usable =
        stored && !stored.awaiting && !stored.pendingSetup && stored.tier
          ? tierScale
            ? stored.key === key
              ? stored
              : null
            : stored.criteriaKey === criteriaKey
              ? stored
              : null
          : null;
      if (!usable) return;
      const capped =
        tiers && !tierScale
          ? capVerdictByConsistency(usable, consistency, cadence)
          : usable;
      displayed = capped?.tier;
    }
    if (!displayed) return;
    const prev = prevDisplayedRef.current.tier;
    if (prev !== undefined && prev !== displayed) {
      recordTierTransition(goalId, prev, displayed);
    }
    prevDisplayedRef.current = { goalId, tier: displayed };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [goalId, key, criteriaKey, needsSetup, managerVerdict, tiersTick, lockTick, consistency, cadence, tierScale, tiers]);

  // Manager verdict wins — authoritative, overrides the AI/deterministic
  // verdict AND the consistency cap. A dev can't self-regrade over it.
  if (managerVerdict) {
    return {
      hasTiers: true,
      tiers,
      tierGoverned,
      verdict: {
        tier: managerVerdict.tier,
        reasoning: managerVerdict.note || "",
        source: "manager",
        gradedByName: managerVerdict.gradedByName || "",
      },
      loading: false,
      consistency,
      regrade: () => {},
    };
  }

  const stored = readGoalTier(goalId);
  // A not-ready goal reports "pending setup" regardless of any cached verdict
  // (which may predate the current definitions being edited). Otherwise the
  // verdict is valid while its BASIS is unchanged: qualitative goals key on
  // criteriaKey (data-independent, so a live-reading change doesn't blank the
  // tier or churn a re-grade); numeric goals key on the exact data `key` since
  // they're re-derived deterministically on every reading change.
  const verdict = needsSetup
    ? SETUP_VERDICT
    : stored && (tierScale ? stored.key === key : stored.criteriaKey === criteriaKey)
      ? stored
      : null;

  // Deterministic cadence-consistency cap — qualitative cadence goals only. A
  // goal filled in one strong period can't read "over achieved" for the year if
  // it skipped most of its due periods. Applied on read (live off entries/locks),
  // so it updates the instant a period is filled — no re-grade needed.
  //
  // `!tierScale` excludes NUMERIC-ladder goals (COUNTER/SCALE/DATE_LOG): those
  // still carry a prose `tiers` object, but they're graded deterministically by
  // gradeNumericTier to be ALWAYS consistent with the number the widget shows —
  // capping that would make the badge contradict the tile.
  const cappedVerdict =
    tiers && !tierScale
      ? capVerdictByConsistency(verdict, consistency, cadence)
      : verdict;

  return {
    hasTiers: !!(tiers || tierScale),
    tiers,
    tierGoverned,
    verdict: cappedVerdict,
    loading: !!(tiers || tierScale) && !cappedVerdict,
    consistency,
    regrade: () =>
      gradeGoalTier({
        goalId,
        goalTitle: spec?.title,
        tiers,
        currentData,
        key,
        criteriaKey,
        gradedDay: localDayStamp(),
        force: true,
      }),
  };
}

/**
 * AI tier verdict for ONE cadence window on its own (e.g. just Q1 of a
 * quarterly goal), independent of every other submitted window — held to the
 * per-window ladder (`resolveLadders(...).cadence`: a manager cadence policy,
 * else `spec.cadenceTiers`, else the whole-cycle ladder with
 * `cadenceFallback: true`), graded against only that window's data.
 *
 * On-demand only, by design: unlike the whole-goal verdict there is no
 * automatic grading effect here — filling a window's fields does NOT spend
 * an AI call on its own. The caller (the cadence stepper's "Save & grade")
 * triggers `grade()` explicitly, matching the existing on-demand pattern.
 *
 *   const { hasTiers, cadenceFallback, verdict, grading, grade } =
 *     useGoalWindowTier(goalId, spec, periodKey, windowStart, windowEnd);
 */
export function useGoalWindowTier(goalId, spec, periodKey, windowStart, windowEnd) {
  useSyncExternalStore(
    subscribeGoalTiers,
    getGoalTiersSnapshot,
    getGoalTiersServerSnapshot,
  );
  // Manager-authored CADENCE criteria (by Goal Code) outrank the goal's own
  // per-window ladder when set — independent of the final-tier policy,
  // which only matters here as the fallback when no per-window ladder exists.
  useSyncExternalStore(
    subscribeTierPolicies,
    getTierPoliciesSnapshot,
    getTierPoliciesServerSnapshot,
  );
  const tierPolicy = readTierPolicy(goalId);
  useEffect(() => {
    hydrateTierPolicies();
  }, []);
  const { entries } = useGoalInputs(goalId);
  const [grading, setGrading] = useState(false);
  // The resolved per-window ladder — and it alone feeds both hashes below,
  // so editing cadenceTiers invalidates every window verdict.
  const ladders = resolveLadders(spec, tierPolicy);
  const tiers = ladders.cadence;
  const tierGoverned = ladders.cadenceGoverned;
  const cadenceFallback = !!tiers && ladders.cadenceFallback;

  const currentData = useMemo(() => {
    if (!periodKey) return "";
    return buildWindowCurrentData(spec, entries, periodKey, windowStart, windowEnd);
  }, [spec, entries, periodKey, windowStart, windowEnd]);

  const key = useMemo(() => {
    if (!tiers || !periodKey) return null;
    return hashStr(JSON.stringify(tiers) + "|" + currentData);
  }, [tiers, currentData, periodKey]);

  const criteriaKey = useMemo(() => {
    if (!tiers) return null;
    return hashStr(JSON.stringify(tiers));
  }, [tiers]);

  const stored = periodKey ? readGoalTier(goalId, periodKey) : null;
  // Valid only while the criteria basis is unchanged — same rule as the
  // whole-goal verdict. A stale window verdict (data changed since the last
  // on-demand grade) still shows until the user re-grades; there's no
  // automatic re-grade to correct it.
  const verdict = stored && stored.criteriaKey === criteriaKey ? stored : null;

  async function grade() {
    if (!goalId || !periodKey || !tiers || !key || grading) return;
    setGrading(true);
    try {
      await gradeGoalTier({
        goalId,
        goalTitle: spec?.title,
        tiers,
        currentData,
        key,
        criteriaKey,
        gradedDay: localDayStamp(),
        periodKey,
        scope: "window",
        ...(cadenceFallback ? { ladderFallback: true } : {}),
        force: true,
      });
    } finally {
      setGrading(false);
    }
  }

  return { hasTiers: !!tiers, tiers, tierGoverned, cadenceFallback, verdict, grading, grade };
}

/**
 * Read a goal's DISPLAYED tier VERDICT synchronously (no hook) — `{ tier,
 * reasoning }` or null — with the cadence-consistency cap applied, i.e. the
 * same tier + explanation the badge shows. For surfaces that rank/filter many
 * goals by tier outside React's hook rules (the Intelligence carousel). Pass
 * the goal's entries + its locked window keys (so
 * the cap matches the badge) + its latest snapshot reading (numeric source for
 * AUTO goals). Callers should force null for needs-setup / no-data goals — this
 * helper trusts a cached qualitative verdict and won't re-derive readiness.
 *
 * Returns null when there's no usable verdict yet (awaiting / pending-setup /
 * not graded). For QUALITATIVE goals it reads the cached AI verdict WITHOUT
 * re-checking the data hash, so right after a data change (before the re-grade
 * lands) it may reflect the prior tier — self-corrects when the new verdict
 * arrives. NUMERIC goals are graded inline, always current with the data.
 */
export function readCappedGoalTier(goalId, spec, entries, lockedKeys, snapReading) {
  // Manager verdict wins — authoritative, overrides AI/deterministic + cap.
  const mgr = readManagerVerdict(goalId);
  if (mgr) return { tier: mgr.tier, reasoning: mgr.note || "", source: "manager" };

  const isScorecard = spec?.widget === SPEC_KINDS.SCORECARD;
  const tierScale = isScorecard ? null : spec?.tierScale || null;

  // Numeric-ladder goals grade deterministically — compute inline rather than
  // depend on a cached verdict: numeric grades are cheap AND not server-
  // persisted, so hydration can't supply them on a fresh device. Matches the
  // number the widget shows (grade-numeric.js). No consistency cap for numeric.
  if (tierScale) {
    const live = readGoalLiveReading(goalId);
    const { snapshot } = currentReadings(spec, live?.widget === spec.widget ? live : null, snapReading);
    const reading = numericReadingFor(spec, entries, snapshot);
    const v = reading ? gradeNumericTier(reading.value, tierScale) : null;
    return v ? { tier: v.tier, reasoning: v.reasoning || "" } : null;
  }

  // Qualitative goals: the AI verdict from the cache, with the consistency cap.
  const stored = readGoalTier(goalId);
  if (!stored || stored.awaiting || stored.pendingSetup || !stored.tier) {
    return null;
  }
  const tiers = resolveLadders(spec, readTierPolicy(goalId)).final;
  const cadence = tiers ? (isSingleRecordWidget(spec?.widget) ? null : specCadence(spec)) : null;
  if (!cadence) return { tier: stored.tier, reasoning: stored.reasoning || "" };
  const cycle = buildCycleWindows({
    entries,
    cadence,
    now: Date.now(),
    lockedKeys,
    ...composedCycleBounds(spec),
  });
  const consistency = cadenceConsistency(cycle);
  const capped = capVerdictByConsistency(stored, consistency, cadence);
  return { tier: capped.tier, reasoning: capped.reasoning || "" };
}

/** The ordered tier ladder + display labels — shared with the UI (Phase 3). */
// Canonical definitions moved to tier-diff.js (pure module — the
// transitions store + tests import the ladder without pulling this
// "use client" hook file). Imported and re-exported here, their
// historical site, so every existing consumer AND this module's own
// internal uses keep working.
export { TIER_ORDER, TIER_LABELS };
/** Map a tier id → the spec.tiers field that holds its criterion. */
export const TIER_FIELD = {
  not_achieved: "notAchieved",
  achieved: "achieved",
  over_achieved: "overAchieved",
  role_model: "roleModel",
};

/** Human plural for a cadence, used in the cap reasoning note. */
const CADENCE_NOUN = {
  monthly: "months",
  quarterly: "quarters",
  weekly: "weeks",
  biweekly: "fortnights",
  daily: "days",
};

/**
 * Balanced cadence-consistency gate — the HIGHEST achievement tier a given
 * logging ratio (satisfied ÷ due periods) can support. Chosen so a goal filled
 * in one strong period among many can't over-claim: you need to keep up with
 * the cadence to earn the top rungs, but a mostly-kept record isn't punished.
 */
function consistencyTierCap(ratio) {
  if (ratio >= 0.8) return "role_model";
  if (ratio >= 0.6) return "over_achieved";
  if (ratio >= 0.4) return "achieved";
  return "not_achieved";
}

/**
 * Cap a qualitative tier verdict by cadence consistency. Only BITES when the AI
 * tier exceeds what the logging ratio supports; needs ≥2 due periods (fewer is
 * too little to judge consistency on). Awaiting / pending-setup verdicts pass
 * through untouched (numeric-ladder goals are excluded at the call site via
 * `!tierScale`). When it caps, it records `cappedFrom` + the consistency figures
 * and appends a plain-language note to the reasoning so the badge/ladder
 * explains why the tier was pulled down.
 */
function capVerdictByConsistency(verdict, consistency, cadence) {
  if (!verdict || !verdict.tier || verdict.awaiting || verdict.pendingSetup) {
    return verdict;
  }
  if (!consistency || consistency.due < 2) return verdict;
  const capTier = consistencyTierCap(consistency.ratio);
  const vIdx = TIER_ORDER.indexOf(verdict.tier);
  const cIdx = TIER_ORDER.indexOf(capTier);
  if (vIdx < 0 || cIdx < 0 || vIdx <= cIdx) return verdict; // at/below the cap already
  const pct = Math.round(consistency.ratio * 100);
  const noun = CADENCE_NOUN[cadence] || "periods";
  const note = `Capped to "${TIER_LABELS[capTier]}" for cadence consistency: only ${consistency.satisfied} of ${consistency.due} due ${noun} logged (${pct}%).`;
  return {
    ...verdict,
    tier: capTier,
    cappedFrom: verdict.tier,
    consistency,
    reasoning: verdict.reasoning ? `${verdict.reasoning} ${note}` : note,
  };
}
