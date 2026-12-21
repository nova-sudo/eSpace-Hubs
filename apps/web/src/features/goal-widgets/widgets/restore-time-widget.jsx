"use client";

import { Badge, Button } from "@/components/ui";
import { shortDate } from "@/lib/date";
import { WidgetShell, TargetChip } from "../widget-shell";
import { useDataSource } from "../data-sources/use-data-source";
import { lowerIsBetterVerdict } from "../partial-verdict";
import { ComplianceLine } from "../compliance-line";
import { usePublishGoalReading } from "../use-publish-reading";
import { useSourceLiveStatus } from "../use-source-live-status";
import { useWidgetControls } from "../widget-controls-context";
import { WidgetHeadline } from "../widget-headline";
import { fmtMs, noDeploysText, runbookState } from "@/features/integrations";

const count = (n, noun) => `${n} ${noun}${n === 1 ? "" : "s"}`;
const span = (minutes) => fmtMs(minutes * 60_000);

function runbookText(runbook) {
  if (runbook?.unread) return "Runbook could not be read";
  const state = runbookState(runbook);
  if (state === "current") return `Runbook changed ${shortDate(runbook.changedAt)}`;
  if (state === "old") return `Runbook not changed since ${shortDate(runbook.changedAt)}`;
  return state === "missing" ? "Runbook file not found" : "No runbook set";
}

/** What happened to one environment this quarter, in a few words. */
function outageText(row, summary) {
  if (row.problem) return row.problem;
  const own = (summary?.list || []).filter((o) => o.env === row.name);
  const open = own.find((o) => o.open);
  if (open) return `Down for ${span(open.minutes)} so far`;
  if (own.length) return `${count(own.length, "outage")}, longest ${span(Math.max(...own.map((o) => o.minutes)))}`;
  return !summary || summary.silent.includes(row.name) ? noDeploysText(row.lastDeployAt) : "No failed deploys";
}

/**
 * Dev environment restoration — read from deploy runs, not typed in.
 *
 * The worst outage is the headline because the goal is a limit on each one.
 * "Nothing failed" is said in words and never shown as a zero, and anything
 * that could not be read is named rather than left out.
 */
export function RestoreTimeWidget({ spec, goal, variant = "light", className, onRetry }) {
  const ds = useDataSource(spec.source);
  const { data, isLoading, error, windowLabel, provenance } = ds;
  const { onEditSetup } = useWidgetControls();
  const summary = data?.summary ?? null;
  const rows = data?.environments ?? [];
  const target = spec.source?.target;
  const worst = summary?.worstMinutes ?? null;
  const problems = rows.filter((r) => r.problem);
  const down = summary?.open > 0;
  const gaps = [...(data?.gaps ?? []), ...(down ? ["an outage has not ended"] : [])];
  const verdict = lowerIsBetterVerdict({ value: worst, target, loosest: spec.tierScale?.achieved, gaps });
  const meets = error ? null : down ? false : verdict.meets;
  const live = useSourceLiveStatus(spec.source, ds, {
    hasValue: summary != null,
    emptyLabel: problems.length ? "Could not read deploys" : "No deploys this quarter",
  });

  const value = summary
    ? [
        worst == null
          ? `no failed deploys in ${count(summary.deploys, "deploy")} in ${windowLabel}`
          : `longest outage ${span(worst)} (${worst} minutes) in ${windowLabel} · ${summary.within} of ${count(summary.outages, "outage")} restored within ${summary.limit} minutes`,
        down ? `${count(summary.open, "environment")} still down` : null,
        verdict.incomplete ? `not final: ${gaps.join(", ")}` : null,
        ...rows.map((r) => `${r.name}: ${outageText(r, summary)}, ${runbookText(r.runbook)}`),
        "on-call cover: not measured, a manager has to confirm it",
      ]
        .filter(Boolean)
        .join(" · ")
    : null;

  usePublishGoalReading(
    goal?.id,
    spec.widget,
    !isLoading && !error && value
      ? {
          value,
          ...(verdict.score != null ? { score: verdict.score, unit: "min" } : {}),
          ...(verdict.incomplete ? { incomplete: true } : {}),
          statusTone: meets === true ? "ok" : meets === false ? "warn" : "accent",
          statusLabel: meets === true ? "on target" : down ? "still down" : meets === false ? "above target" : verdict.incomplete ? "not final" : "tracked",
          provenance,
        }
      : null,
    { hold: live.pending || isLoading || Boolean(error) },
  );

  return (
    <WidgetShell
      spec={spec}
      provenance={provenance}
      variant={variant}
      label={`Restore time · ${windowLabel}`}
      title={goal?.title || spec.title}
      rightChip={<TargetChip target={target} unit=" min" variant={variant} />}
      onRetry={onRetry}
      className={className}
    >
      {data?.needsScope ? (
        <div className="flex h-full flex-col items-start justify-center gap-3">
          <p className="text-[13px] leading-[1.45] text-fg">
            Pick your dev environments once, and their restore times fill in by themselves.
          </p>
          {onEditSetup ? (
            <Button size="sm" onClick={onEditSetup}>
              Add environments
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="flex h-full flex-col gap-2">
          <WidgetHeadline
            status={live}
            skeleton="w-[4ch]"
            after={
              meets != null ? (
                <Badge tone={meets ? "mint" : "peach"} className="ml-auto">
                  {down ? "Still down" : meets ? "On target" : "Above target"}
                </Badge>
              ) : summary && !error && verdict.incomplete ? (
                <Badge tone="lemon" className="ml-auto">
                  Not final
                </Badge>
              ) : null
            }
          >
            {summary == null ? null : worst == null ? "No failures" : span(worst)}
          </WidgetHeadline>
          {summary ? (
            <p className="text-[12.5px] text-muted-fg">
              {worst == null
                ? `${count(summary.deploys, "deploy")}, none failed`
                : `Longest outage. ${summary.within} of ${count(summary.outages, "outage")} restored within ${summary.limit} min, ${count(summary.deploys, "deploy")}`}
            </p>
          ) : null}

          <ul className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto pr-1 text-[13px]">
            {rows.map((r) => {
              const outage = summary?.list.find((o) => o.env === r.name && o.open);
              return (
                <li key={r.name} className="rounded-[var(--radius-md)] bg-card-alt px-2 py-1.5">
                  <div className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate font-bold text-fg" title={r.name}>
                      {r.name}
                    </span>
                    {outage ? <Badge tone="peach">Down</Badge> : r.problem ? <Badge tone="lemon">Not read</Badge> : null}
                  </div>
                  <p className="text-[12px] leading-snug text-muted-fg">
                    {outageText(r, summary)}. {r.problem ? null : `${runbookText(r.runbook)}.`}
                  </p>
                </li>
              );
            })}
          </ul>

          <p className="text-[11.5px] leading-snug text-muted-fg">
            Counted from the first failed deploy to the next good one. On-call cover: not measured.
          </p>
          <ComplianceLine goalId={goal?.id} variant={variant} />
        </div>
      )}
    </WidgetShell>
  );
}
