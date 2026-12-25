"use client";

import { Badge, Bars, Label } from "@/components/ui";
import { WidgetShell, TargetChip } from "../widget-shell";
import { useDataSource } from "../data-sources/use-data-source";
import { evalTarget } from "./merged-count-widget";
import { NeedsScopeBanner } from "./build-events-shared";
import { usePublishGoalReading } from "../use-publish-reading";
import { useSourceLiveStatus } from "../use-source-live-status";
import { WidgetHeadline } from "../widget-headline";

/**
 * AUTO widget — median build duration in MINUTES for successful
 * builds in the window. Tracks delivery lead-time as a CI proxy:
 *
 *   - Median is the headline (50th percentile is more honest than
 *     mean when one runaway build skews everything).
 *   - 6-bucket histogram across [<1m, 1-5, 5-15, 15-30, 30-60, 60m+]
 *     so the user can see the shape of their build times at a
 *     glance.
 *   - Sub-line shows n (number of successful builds in window) so
 *     the median isn't read as "all my builds take this long" when
 *     it's actually based on only a handful.
 *
 * Target is interpreted as MINUTES (consistent with the unit in the
 * source spec). `op: "<="` works as you'd expect — "lead time
 * should be at most 15 minutes".
 *
 * Headline shows "—" rather than a fake 0 when no successful builds
 * exist (`medianMin === null`).
 */
export function LeadTimeWidget({
  spec,
  goal,
  variant = "light",
  className,
  onRetry,
}) {
  const ds = useDataSource(spec.source);
  const { data, isLoading, error, windowLabel, provenance } = ds;
  const needsScope = data?.needsScope === true;
  const medianMin = data?.medianMin ?? null;
  const histogram = data?.histogram || [];
  const n = data?.n ?? 0;
  const target = spec.source?.target;
  const hit =
    target && medianMin != null ? evalTarget(medianMin, target) : null;
  const live = useSourceLiveStatus(spec.source, ds, { hasValue: !isLoading && medianMin != null, emptyLabel: "No successful builds yet" });

  usePublishGoalReading(
    goal?.id,
    spec.widget,
    !needsScope && !isLoading && !error && medianMin != null
      ? {
          value: `${formatMin(medianMin)} median · n=${n}`,
          // The median in minutes, for snapshots (the text above has no one
          // unit). Not `score`: the tier grader reads that as a percentage.
          minutes: medianMin,
          statusTone: hit === true ? "ok" : hit === false ? "warn" : "accent",
          statusLabel: hit === true ? "on target" : hit === false ? "above target" : "tracked",
          provenance,
        }
      : null,
    { hold: live.pending || Boolean(error) },
  );

  return (
    <WidgetShell
      spec={spec}
      provenance={provenance}
      variant={variant}
      label={`Lead time · ${windowLabel}`}
      title={goal?.title || spec.title}
      rightChip={<TargetChip target={target} unit="min" variant={variant} />}
      onRetry={onRetry}
      className={className}
    >
      {needsScope ? (
        <NeedsScopeBanner provider={spec.source?.provider} />
      ) : (
        <div className="flex h-full flex-col justify-between gap-2">
          <WidgetHeadline
            status={live}
            skeleton="w-[3.5ch]"
            after={
              <>
                {medianMin != null ? <span className="text-[13px] text-muted-fg">median</span> : null}
                {hit != null ? (
                  <Badge tone={hit ? "mint" : "peach"} className="ml-auto">
                    {hit ? "On target" : "Above target"}
                  </Badge>
                ) : null}
              </>
            }
          >
            {medianMin == null ? null : formatMin(medianMin)}
          </WidgetHeadline>
          {histogram.length > 0 && n > 0 ? (
            <>
              <Bars data={histogram.map((b) => ({ n: b.n, label: b.bin }))} height={48} />
              <div className="flex gap-1">
                {histogram.map((b) => (
                  <span key={b.bin} className="flex-1 text-center text-[11px] text-muted-fg">
                    {b.bin}
                  </span>
                ))}
              </div>
            </>
          ) : null}
          {n > 0 ? (
            <Label>
              {n} successful build{n === 1 ? "" : "s"} {windowLabel}
            </Label>
          ) : null}
        </div>
      )}
    </WidgetShell>
  );
}

/**
 * Pretty-print a minutes value. < 60 → "12m", < 1440 → "1h 23m",
 * ≥ 1440 → "2d 3h". Picked so the headline reads naturally for
 * everything from short CI jobs (~5m) to long Jenkins pipelines
 * with deploy approvals (~hours).
 */
function formatMin(min) {
  if (!Number.isFinite(min)) return "—";
  if (min < 60) return `${Math.round(min)}m`;
  if (min < 24 * 60) {
    const h = Math.floor(min / 60);
    const m = Math.round(min - h * 60);
    return m === 0 ? `${h}h` : `${h}h ${m}m`;
  }
  const d = Math.floor(min / (24 * 60));
  const h = Math.round((min - d * 24 * 60) / 60);
  return h === 0 ? `${d}d` : `${d}d ${h}h`;
}
