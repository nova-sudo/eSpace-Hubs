"use client";

import { Badge, Button } from "@/components/ui";
import { WidgetShell, TargetChip } from "../widget-shell";
import { useDataSource } from "../data-sources/use-data-source";
import { lowerIsBetterVerdict } from "../partial-verdict";
import { ComplianceLine } from "../compliance-line";
import { usePublishGoalReading } from "../use-publish-reading";
import { useSourceLiveStatus } from "../use-source-live-status";
import { WidgetHeadline } from "../widget-headline";
import { useGoalInputs } from "@/features/goal-inputs";
import { disputedFixes } from "@/features/integrations";

const REASONS = { revert: "Revert", label: "Bug label", hotfix: "Hotfix", ticket: "Bug ticket" };

/** A `hotfix` label counts like a bug label; say which one it was. */
function reasonLabel(d) {
  if (d.reason === "label" && (d.mr.labels || []).some((l) => /hotfix$/i.test(String(l).trim()))) return "Hotfix label";
  return REASONS[d.reason];
}
const count = (n, noun) => `${n} ${noun}${n === 1 ? "" : "s"}`;

/**
 * Post-delivery defects — how much of what someone merged this quarter had to
 * be repaired, found from the repairs themselves rather than typed in.
 *
 * A wrong match can be disputed. The defect stays in the rate and is shown as
 * disputed, on the tile and to the grader, for the manager to settle.
 */
export function DefectRateWidget({ spec, goal, variant = "light", className, onRetry }) {
  const ds = useDataSource(spec.source);
  const { data, isLoading, error, windowLabel, provenance } = ds;
  const { entries, append } = useGoalInputs(goal?.id);
  const disputes = disputedFixes(entries);

  const rate = data?.rate ?? null;
  const deliverables = data?.deliverables ?? 0;
  const defects = data?.defects ?? [];
  const disputed = defects.filter((d) => disputes.has(d.mr.id)).length;
  const target = spec.source?.target;
  const gaps = data?.gaps ?? [];
  const verdict = lowerIsBetterVerdict({ value: rate, target, loosest: spec.tierScale?.achieved, gaps });
  // A failed refresh may have dropped a whole host, so it proves nothing.
  const meets = error ? null : verdict.meets;
  const live = useSourceLiveStatus(spec.source, ds, {
    hasValue: rate != null,
    emptyLabel: defects.length ? "No merges this quarter" : "No merges yet",
  });

  const facts = [
    defects.length ? `root cause written down for ${data.withRootCause} of ${defects.length}` : null,
    defects.length ? `${data.major} labelled major or critical` : null,
    disputed ? `${disputed} disputed by the developer, still counted` : null,
    data?.unmatched ? `${data.unmatched} more could not be traced to a PR` : null,
  ].filter(Boolean);

  usePublishGoalReading(
    goal?.id,
    spec.widget,
    !isLoading && !error && data && (rate != null || defects.length)
      ? {
          value: [
            rate != null
              ? `${rate}% defect rate in ${windowLabel} · ${count(defects.length, "defect")} in ${count(deliverables, "merged PR")}`
              : `no defect rate: no PR merged in ${windowLabel} · ${count(defects.length, "defect")} found in earlier work`,
            verdict.incomplete ? `not final: ${gaps.join(", ")}` : null,
            ...facts,
            "preventive actions: not measured",
          ]
            .filter(Boolean)
            .join(" · "),
          ...(verdict.score != null ? { score: verdict.score, unit: "%" } : {}),
          ...(verdict.incomplete ? { incomplete: true } : {}),
          statusTone: meets === true ? "ok" : meets === false ? "warn" : "accent",
          statusLabel: meets === true ? "on target" : meets === false ? "above target" : verdict.incomplete ? "not final" : "tracked",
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
      label={`Defects · ${windowLabel}`}
      title={goal?.title || spec.title}
      rightChip={<TargetChip target={target} unit="%" variant={variant} />}
      about={[
        "Counts reverts, bug and hotfix PRs against the PR they repair.",
        data?.plainFixes ? `${data.plainFixes} titled only "fix:" not counted.` : null,
      ]
        .filter(Boolean)
        .join(" ")}
      onRetry={onRetry}
      className={className}
    >
      <div className="flex h-full flex-col gap-2">
        <WidgetHeadline
          status={live}
          skeleton="w-[3ch]"
          after={
            <>
              <span className="text-[13px] text-muted-fg">
                {count(defects.length, "defect")} in {count(deliverables, "merged PR")}
              </span>
              {meets != null ? (
                <Badge tone={meets ? "mint" : "peach"} className="ml-auto">
                  {meets ? "On target" : "Above target"}
                </Badge>
              ) : rate != null && !error && verdict.incomplete ? (
                <Badge tone="lemon" className="ml-auto">
                  Not final
                </Badge>
              ) : null}
            </>
          }
        >
          {rate == null ? null : `${rate}%`}
        </WidgetHeadline>

        {defects.length ? (
          <ul className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto pr-1 text-[13px]">
            {defects.map((d) => {
              const isDisputed = disputes.has(d.mr.id);
              return (
                <li key={d.mr.id} className="flex items-center gap-2 rounded-[var(--radius-md)] bg-card-alt px-2 py-1.5">
                  <Badge tone={isDisputed ? "lemon" : "peach"} className="shrink-0">
                    {isDisputed ? "Disputed" : reasonLabel(d)}
                  </Badge>
                  <div className="min-w-0 flex-1">
                    <a
                      href={d.mr.web_url}
                      target="_blank"
                      rel="noreferrer"
                      className="block truncate font-bold text-fg underline-offset-2 hover:underline"
                      title={d.mr.title}
                    >
                      #{d.mr.number} {d.mr.title}
                    </a>
                    <p className="truncate text-[12px] text-muted-fg" title={d.rootCause || undefined}>
                      Repairs your #{d.origin.number}. {d.rootCause ? `Root cause: ${d.rootCause}` : "Root cause missing."}
                    </p>
                  </div>
                  {goal?.id ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="shrink-0"
                      title={isDisputed ? "Withdraw the dispute" : "Say this is not a defect in your PR. It still counts until your manager decides."}
                      onClick={() => append({ disputedFix: d.mr.id, disputed: !isDisputed })}
                    >
                      {isDisputed ? "Withdraw" : "Dispute"}
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : null}

        <p className="text-[12.5px] leading-snug text-muted-fg">
          {data
            ? [
                gaps.length ? `Not final: ${gaps.join("; ")}.` : data.jiraConnected ? null : "Connect Jira to include bug tickets.",
                data.unmatched ? `${data.unmatched} fix${data.unmatched === 1 ? "" : "es"} could not be traced to a PR.` : null,
                "Preventive actions: not measured.",
              ]
                .filter(Boolean)
                .join(" ")
            : "Finds reverts, bug and hotfix PRs in the repos you ship to."}
        </p>

        <ComplianceLine goalId={goal?.id} variant={variant} />
      </div>
    </WidgetShell>
  );
}
