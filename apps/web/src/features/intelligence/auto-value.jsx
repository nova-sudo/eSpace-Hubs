"use client";

/**
 * Live value + target for an AUTO goal on the hub card.
 *
 * Replaces the opaque "computed from your activity" line with the actual
 * number the integration produced and how it stacks against target — e.g.
 * "12 merged · target ≥ 10 ✓". Reuses goal-widgets' `useDataSource`, the
 * same resolver the dashboard tiles + check-in read-outs use, so there's
 * one source of truth for the metric math.
 *
 * Graceful by design: AUTO kinds without a `spec.source` (CODE_RUBRIC,
 * SCORECARD) fall back to the generic note rather than rendering a wrong
 * number.
 */

import { useSyncExternalStore } from "react";
import { LiveValue } from "@/components/ui";
import { hasOwnNumber, unitOf } from "@/features/goal-inputs";
import { useDataSource, useSourceLiveStatus } from "@/features/goal-widgets";
import {
  getGoalLiveReadingsServerSnapshot,
  getGoalLiveReadingsSnapshot,
  readGoalLiveReading,
  subscribeGoalLiveReadings,
} from "@/features/goal-tiers";
import { SOURCE_METRICS } from "@/features/goal-specs";
import { fmtMs } from "@/features/integrations";

// metric → how to pull the single headline scalar out of useDataSource's
// per-metric `data` shape, plus its unit. Lower-is-better metrics are
// flagged so the target check knows which direction "good" runs.
const METRIC_HEADLINE = {
  // A zero count is "No merges yet" (the empty state), same as the Goals tile.
  [SOURCE_METRICS.MERGED_COUNT]: (d) => ({ value: d?.count ? d.count : null, unit: "merged" }),
  [SOURCE_METRICS.AVG_ROUNDS]: (d) => ({
    value: d?.value == null ? null : round1(d.value),
    unit: "rounds",
  }),
  [SOURCE_METRICS.MEDIAN_TURNAROUND]: (d) => ({
    value: d?.median == null ? null : Math.round(d.median * 24),
    unit: "h",
  }),
  [SOURCE_METRICS.LINKAGE_PCT]: (d) => ({ value: d?.pct, unit: "%" }),
  [SOURCE_METRICS.FIRST_PASS_RATE]: (d) => ({ value: d?.pct, unit: "%" }),
  [SOURCE_METRICS.TICKET_CYCLE_TIME]: (d) => ({
    value: d?.median == null ? null : round1(d.median),
    unit: "d",
  }),
  [SOURCE_METRICS.ASSISTED_SHARE]: shareHeadline("assisted"),
  [SOURCE_METRICS.LABEL_SHARE]: shareHeadline("assisted"),
  [SOURCE_METRICS.TICKET_TYPE_SHARE]: shareHeadline("matched"),
  [SOURCE_METRICS.DEPLOY_FREQUENCY]: (d) => ({ value: d?.count ? d.count : null, unit: "deploys" }),
  [SOURCE_METRICS.LEAD_TIME]: (d) => ({
    value: d?.medianMin == null ? null : fmtMs(d.medianMin * 60_000),
    unit: "",
  }),
  [SOURCE_METRICS.BUILD_PASS_RATE]: (d) => ({ value: d?.pct, unit: "%" }),
  // These two can only go up as more is read, so a gap makes them "not final".
  [SOURCE_METRICS.DEFECT_RATE]: (d) => ({ value: d?.rate, unit: "%", notFinal: d?.gaps?.length > 0 }),
  [SOURCE_METRICS.RESTORE_TIME]: (d) => ({
    value: d?.summary?.worstMinutes == null ? null : fmtMs(d.summary.worstMinutes * 60_000),
    unit: "",
    notFinal: d?.gaps?.length > 0 || d?.summary?.open > 0,
  }),
};

function shareHeadline(countField) {
  return (d) =>
    d?.mode === "count"
      ? { value: d.total ? d[countField] : null, unit: "PRs" }
      : { value: d?.pct, unit: "%" };
}

/** Why a feed that answered still has no number, in the words its tile uses. */
function emptyLabelFor(metric, data) {
  if (metric === SOURCE_METRICS.MERGED_COUNT) return "No merges yet this year";
  if (metric !== SOURCE_METRICS.RESTORE_TIME) return undefined;
  if (data?.gaps?.length) return "Not final";
  return data?.summary ? "No outages" : "No deploys";
}

/**
 * The live headline scalar for an AUTO spec — the one number the hub card,
 * the objective bands and the focus hero all show.
 *
 * Never blanks a number the user already saw: when the provider feed has
 * nothing yet (cold load, refresh failed, rate limited) it falls back to the
 * widget's last PUBLISHED reading (goal-tiers live-readings store, persisted),
 * and `status` says how fresh the value is for `<LiveValue>`.
 *
 * @param {object|null} spec  pass null for a non-AUTO goal; the hook still
 *        runs (hook order) but short-circuits.
 * @param {object|null} [reading]  the goal's latest snapshot reading: the last
 *        resort, and the number the goals map shows (`fromSnapshot`)
 * @returns {{ supported: boolean, isLoading: boolean, value: number|null,
 *             unit: string, target: object|null, lastKnown: boolean,
 *             status: object }}
 *        `supported` is false when the metric has no mapped headline.
 *        `isLoading` is true only when there is nothing at all to show.
 */
export function useAutoHeadline(spec, reading = null) {
  const source = spec?.source || null;
  // Hook must run every render — useDataSource short-circuits to
  // { data: null } when source/metric is missing, so calling it with a
  // null source is safe.
  const ds = useDataSource(source);
  const mapper = source?.metric ? METRIC_HEADLINE[source.metric] : null;
  useSyncExternalStore(
    subscribeGoalLiveReadings,
    getGoalLiveReadingsSnapshot,
    getGoalLiveReadingsServerSnapshot,
  );

  let value = null;
  let unit = "";
  let lastKnown = false;
  let notFinal = false;
  let fromSnapshot = false;
  if (mapper) {
    const live = mapper(ds.data);
    unit = live.unit || "";
    notFinal = live.notFinal === true;
    if (live.value != null && !Number.isNaN(Number(live.value))) {
      value = live.value;
    } else {
      // Last-known: the score the Goals tile published for this goal. The
      // mapper reads its own field, so hand it the score under every name.
      const stored = spec?.goalId ? readGoalLiveReading(spec.goalId) : null;
      if (stored && stored.widget === spec.widget && Number.isFinite(stored.score)) {
        const s = stored.score;
        const fb = mapper({ count: s, value: s, median: s, pct: s });
        if (fb.value != null && !Number.isNaN(Number(fb.value))) {
          value = fb.value;
          lastKnown = true;
        }
      }
    }
  }
  // Lead times are frozen in a unit of their own, so they don't fall back.
  const frozen = Number(reading?.cumulative ?? reading?.weekContribution ?? NaN);
  if (mapper && value == null && Number.isFinite(frozen) && hasOwnNumber(spec) && spec.widget !== "LEAD_TIME") {
    value = round1(frozen);
    unit = unit || unitOf(spec).trim();
    lastKnown = true;
    fromSnapshot = true;
  }
  const status = useSourceLiveStatus(mapper ? source : null, ds, {
    hasValue: value != null,
    emptyLabel: emptyLabelFor(source?.metric, ds.data),
  });
  if (!mapper) {
    return { supported: false, isLoading: false, value: null, unit: "", target: null, lastKnown: false, notFinal: false, status };
  }
  return {
    supported: true,
    isLoading: value == null && status.pending,
    value,
    unit,
    target: source.target || null,
    lastKnown,
    fromSnapshot,
    notFinal,
    status,
  };
}

/** One goal's live number for a dense row; the unit word goes to the tooltip. */
export function AutoGoalValue({ spec, reading }) {
  const { supported, value, unit, fromSnapshot, notFinal, status } = useAutoHeadline(spec, reading);
  if (!supported) return <span className="text-muted-fg">—</span>;
  const short = value == null ? "" : unit && unit.length <= 2 ? `${value}${unit}` : String(value);
  return (
    <LiveValue
      status={{ ...status, emptyLabel: status.emptyLabel && status.emptyLabel.length <= 11 ? status.emptyLabel : "None yet" }}
      layout="compact"
      skeleton="w-[3ch]"
      messageClassName="text-[12px]"
    >
      <span
        className="flex flex-col items-end leading-tight"
        title={`${value} ${unit}`.trim() + (fromSnapshot ? " in the last snapshot" : "") + (notFinal ? " so far. Some of the data could not be read." : "")}
      >
        {short}
        {notFinal ? <span className="text-[11.5px] font-semibold text-lemon-text">not final</span> : null}
      </span>
    </LiveValue>
  );
}

function round1(n) {
  return Math.round(Number(n) * 10) / 10;
}
