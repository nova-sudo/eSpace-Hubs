"use client";

import { useMemo } from "react";
import { Badge } from "@/components/ui";
import { WidgetShell, TargetChip } from "../widget-shell";
import { useDataSource } from "../data-sources/use-data-source";
import { evalTarget } from "./merged-count-widget";
import { ComplianceLine } from "../compliance-line";
import { usePublishGoalReading } from "../use-publish-reading";
import { useSourceLiveStatus } from "../use-source-live-status";
import { WidgetHeadline } from "../widget-headline";
import { partWords, useGoalClaims } from "@/features/goal-claims";
import { useGoalContext } from "@/features/goal-context";
import { fmtMs, useProviderLinks, githubMergedPrsUrl, gitlabMergedMrsUrl } from "@/features/integrations";
import { SourceLinks } from "../source-links";
import { DAY_MS } from "@/lib/date";

/**
 * Labelled pull requests — merged PRs carrying one of the watched labels.
 *
 * Headline: share (%) or count of merged PRs in the window that matched
 * Sub:      the split, plus which labels were actually seen
 *
 * One widget, two presets. ASSISTED_SHARE watches the assistant labels by
 * default; LABEL_SHARE watches whatever the spec names or the user picked
 * (a `label_select` context answer). Everything else — the window, the
 * repo scope, the floor caveat — is identical, so it is one component.
 *
 * The honest framing matters more than usual here, because the number is
 * easy to over-read. A label says someone CLAIMED something about a pull
 * request — an assistant that it helped, a bot that the PR fixes a bug —
 * and a qualifying merge that was never labelled is invisible. So the
 * figure is a floor rather than a measurement, and the widget, the
 * reading and the grader all say so.
 */
export function LabelShareWidget({
  spec,
  goal,
  variant = "light",
  className,
  onRetry,
  assisted = false,
}) {
  const { answers } = useGoalContext(goal?.id);
  const { claims } = useGoalClaims(goal?.id);

  // A spec that asked the user which labels to watch stores the answer as
  // context, not on the source. Fold it in here so `useDataSource` sees one
  // shape — the same resolution order the snapshot capture applies.
  const source = useMemo(() => {
    const base = spec.source || null;
    if (!base || (Array.isArray(base.labels) && base.labels.length > 0)) return base;
    const picked = labelAnswers(spec, answers);
    return picked.length > 0 ? { ...base, labels: picked } : base;
  }, [spec, answers]);

  const ds = useDataSource(source);
  const { data, isLoading, error, windowLabel, provenance } = ds;
  const hosts = useProviderLinks();
  const mode = data?.mode === "count" ? "count" : "share";
  const pct = data?.pct ?? null;
  const hits = data?.assisted ?? 0;
  const total = data?.total ?? 0;
  const matched = Array.isArray(data?.matched) ? data.matched : [];
  const watched = Array.isArray(data?.watchedLabels) ? data.watchedLabels : [];
  const needsLabels = Boolean(data?.needsLabels);
  const target = spec.source?.target;
  const headline = mode === "count" ? (total > 0 ? hits : null) : pct;
  const unit = mode === "count" ? "PRs" : "%";
  const meets = target && headline != null ? evalTarget(headline, target) : null;
  const live = useSourceLiveStatus(source, ds, {
    hasValue: headline != null,
    emptyLabel: needsLabels ? "Pick labels to count" : "No merges yet",
  });

  // Nothing matched across a non-empty window is ambiguous: either nothing
  // qualified, or the team labels it something this goal is not watching.
  // Saying "0" alone would pick the first reading silently.
  const noneMatched = headline === 0 && total > 0;
  const noun = assisted ? "assisted" : "labelled";
  const signature = data?.signature === true;
  const quarters = assisted && Array.isArray(data?.quarters) ? data.quarters : [];
  const turnaround = assisted ? data?.turnaround : null;
  const comparesSpeed = turnaround?.assistedDays != null && turnaround?.otherDays != null;
  const speedText = comparesSpeed
    ? `median open to merge ${fmtMs(turnaround.assistedDays * DAY_MS)} with an assistant, ${fmtMs(turnaround.otherDays * DAY_MS)} without`
    : null;
  // A signature can't be expressed as a label search, so link the whole list.
  const linkLabels = signature ? undefined : watched;

  // The same search on the provider's own site — scoped exactly like the
  // number (author, this year, these labels, this repo) so a reader can
  // check the count without trusting the tile.
  const provider = source?.provider || "combined";
  const repoScope = source?.filter?.repo || null;
  const checkLinks = [
    (provider === "github" || provider === "combined") && hosts.github.connected && watched.length
      ? { label: "Check on GitHub", href: githubMergedPrsUrl({ repo: repoScope, author: hosts.github.username, labels: linkLabels }) }
      : null,
    (provider === "gitlab" || provider === "combined") && hosts.gitlab.connected && watched.length
      ? { label: "Check on GitLab", href: gitlabMergedMrsUrl({ baseUrl: hosts.gitlab.baseUrl, repo: repoScope, author: hosts.gitlab.username, labels: linkLabels }) }
      : null,
  ];

  usePublishGoalReading(
    goal?.id,
    spec.widget,
    !isLoading && !error && headline != null
      ? {
          value:
            (mode === "count"
              ? `${hits} of ${total} merged PRs ${noun}`
              : `${pct}% of merged PRs ${noun}${assisted ? ` in ${windowLabel}` : ""} · ${hits} of ${total}`) +
            (matched.length ? ` · labels seen: ${matched.join(", ")}` : "") +
            (noneMatched ? ` · no PR carried ${signature ? "an assistant label or signature" : watched.join(" or ")}` : "") +
            quarters
              .slice(0, -1)
              .map((q) => ` · ${q.label}: ${q.pct == null ? "no merges" : `${q.pct}% (${q.assisted} of ${q.total})`}`)
              .join("") +
            (speedText ? ` · ${speedText}` : "") +
            (assisted ? ` · ${partWords(claims, "hours_saved", "Hours saved")}` : ""),
          score: headline,
          unit,
          statusTone: meets === true ? "ok" : meets === false ? "warn" : "accent",
          statusLabel: meets === true ? "on target" : meets === false ? "below target" : "tracked",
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
      label={`${assisted ? "Assisted merges" : "Labelled merges"} · ${windowLabel}`}
      title={goal?.title || spec.title}
      rightChip={<TargetChip target={target} unit={unit} variant={variant} />}
      onRetry={onRetry}
      className={className}
      about={
        needsLabels
          ? null
          : signature
            ? "Counts merged PRs with an assistant label or Claude Code's signature in the description. Unmarked work can't be seen, so the real share may be higher."
            : `Counts merged PRs labelled ${(matched.length ? matched : watched).join(" or ")}. Unlabelled ones can't be seen, so the real number may be higher.`
      }
      sourceLinks={<SourceLinks links={checkLinks} />}
    >
      <div className="flex h-full flex-col justify-between gap-2">
        <WidgetHeadline
          status={live}
          skeleton="w-[3ch]"
          after={
            meets != null ? (
              <Badge tone={meets ? "mint" : "peach"} className="ml-auto">
                {meets ? "On target" : "Below target"}
              </Badge>
            ) : null
          }
        >
          {headline == null ? null : mode === "count" ? headline : `${headline}%`}
        </WidgetHeadline>

        {headline != null ? (
          <p className="text-[12.5px] text-muted-fg">
            <strong className="text-fg">{hits}</strong> of <strong className="text-fg">{total}</strong> merged PRs {noun}
          </p>
        ) : null}

        <div className="flex h-2 w-full overflow-hidden rounded-full bg-track">
          <div className="bg-ink" style={{ width: `${pct ?? 0}%` }} />
        </div>

        {quarters.length > 1 ? (
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-[12.5px] text-muted-fg">
            {quarters.slice(0, -1).map((q) => (
              <span key={q.key}>
                {q.label}: <strong className="text-fg">{q.pct == null ? "no merges" : `${q.pct}%`}</strong>
              </span>
            ))}
          </div>
        ) : null}
        {assisted && total > 0 && speedText ? (
          <p className="text-[12.5px] leading-snug text-muted-fg">
            {`${speedText.charAt(0).toUpperCase()}${speedText.slice(1)}.`}
          </p>
        ) : null}

        {needsLabels || noneMatched ? (
          <p className="text-[12.5px] leading-snug text-fg">
            {needsLabels
              ? "No labels chosen yet. Pick which PR labels this goal should count in Edit setup."
              : signature
                ? "No merged PR carried an assistant label or signature."
                : `No merged PR carried ${watched.join(" or ")}. Either nothing qualified, or your team uses another label.`}
          </p>
        ) : null}

        {/* One week never meets a count set for the year, so "0 of 1 week" under
            an "On target" tile would be a contradiction, not history. */}
        {mode === "count" ? null : <ComplianceLine goalId={goal?.id} variant={variant} />}
      </div>
    </WidgetShell>
  );
}

/**
 * The labels a spec's `label_select` question(s) were answered with, in
 * question order. Empty when the spec asked nothing or nothing was answered.
 */
export function labelAnswers(spec, answers) {
  const questions = Array.isArray(spec?.context?.questions) ? spec.context.questions : [];
  const out = [];
  for (const q of questions) {
    if (q?.kind !== "label_select") continue;
    const value = answers?.[q.id];
    const list = Array.isArray(value)
      ? value
      : typeof value === "string"
        ? value.split(/\r?\n/)
        : [];
    for (const item of list) {
      const name = typeof item === "string" ? item.trim().toLowerCase() : "";
      if (name && !out.includes(name)) out.push(name);
    }
  }
  return out;
}
