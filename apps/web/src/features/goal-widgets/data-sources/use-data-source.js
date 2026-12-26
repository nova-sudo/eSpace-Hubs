"use client";

/**
 * Single point of translation between `spec.source` and a concrete data hook.
 *
 * Why centralize?
 *   - AUTO widgets would otherwise each import their own integration hooks,
 *     duplicating the "window → sinceIso" math and the combined/single
 *     provider routing. Centralizing isolates that logic behind ONE hook
 *     and keeps widgets tiny + swappable.
 *   - Adding a new source metric is one `case` in `applyMetric()` plus a
 *     one-line entry in `PROVIDER_ROUTES`.
 *
 * Contract:
 *   const { data, isLoading, error, windowDays } = useDataSource(spec.source);
 *   `data` is the shape the widget cares about (e.g. a number for
 *   merged_count, a histogram for turnaround). Each widget knows what to
 *   expect based on `spec.source.metric`.
 */

import { isoDaysAgo, startOfYearIso, startOfYearMs, DAY_MS } from "@/lib/date";
import {
  useCombinedMergedSince,
  useGitlabMergedSince,
  useGithubMergedSince,
  useJiraTickets,
  useBuildEventsSince,
  useGithubReviewCounts,
  avgReviewerComments,
  linkagePct,
  firstPassRatePct,
  labelSharePct,
  resolveWatchedLabels,
  watchesSignature,
  assistedSharePct,
  assistedByQuarter,
  assistedTurnaround,
  mergedInQuarter,
  quarterOf,
  restoreGaps,
  ticketTypeSharePct,
  parseTicketTypes,
  useJiraIssueTypes,
  useEscapedDefects,
  useClearedDefects,
  useEnvironmentRuns,
  restoreSummary,
  escapedDefects,
  medianTurnaroundDays,
  mergedWithin,
  mergedTrend,
  turnaroundHistogram,
  resolvedTicketsInWindow,
  medianTicketCycleDays,
  ticketCycleHistogram,
  filterMrsByRepo,
  deployFrequency,
  leadTimeStats,
  buildPassRate,
  SOURCE_METRICS,
} from "./source-deps";
import { metricNeedsJiraIssueTypes, metricNeedsJiraTickets } from "./jira-gate";

/**
 * F5 — data honesty. One provenance record rides along with every metric
 * so widgets can render a chip saying what the number is actually made of
 * instead of presenting a sample with full confidence:
 *   sample    — rows the number is computed from (null while loading)
 *   unit      — what a row is ("MRs", "tickets", "builds")
 *   window    — the window genuinely covered (the YTD label)
 *   fetchedAt — epoch ms the underlying fetch last resolved (null = never)
 *   truncated — the number has a known limit the grader must hear about
 *   complete  — with `truncated`: every row WAS read, and the limit is only
 *               about what the source can't show (an unlabelled PR). The chip
 *               then doesn't say "partial", which read as PRs gone missing.
 *   note      — human explanation of the limit
 *   error     — the fetch failed; the rendered number is stale or absent
 */
function provenanceFor({ sample, unit, window, fetchedAt, truncated = false, complete = false, note = null, error = null }) {
  return {
    sample: sample ?? null,
    unit,
    window,
    fetchedAt: fetchedAt ?? null,
    truncated: Boolean(truncated),
    complete: Boolean(complete),
    note: truncated ? note : null,
    error: Boolean(error),
  };
}

/** Resolve provider → the "merged since" hook. */
function useMergedByProvider(provider, sinceIso) {
  const combined = useCombinedMergedSince(
    provider === "combined" ? sinceIso : null,
  );
  const gitlab = useGitlabMergedSince(
    provider === "gitlab" ? sinceIso : null,
  );
  const github = useGithubMergedSince(
    provider === "github" ? sinceIso : null,
  );
  if (provider === "combined") return combined;
  if (provider === "gitlab") return gitlab;
  if (provider === "github") return github;
  // Unknown provider — treat as combined for graceful degradation.
  return combined;
}

/**
 * The main hook. One call per AUTO widget; returns the already-computed
 * scalar/histogram the widget needs.
 *
 * Important: we call every potentially-useful underlying hook
 * unconditionally (React hook rules). We pass `null` as `since` to the
 * ones we don't need so they short-circuit inside useSwrIf.
 */
export function useDataSource(source) {
  // Year-to-date window. The L2s are annual goals, so every auto metric is
  // measured Jan 1 → today rather than a rolling `spec.source.window` slice
  // (which left short-window goals reading "—"). `sinceIso` snaps to UTC
  // midnight of Jan 1 — constant all year, so SWR cache keys never thrash.
  // `days` is the YTD span (a rate denominator + the client-side merged
  // filter); `windowLabel` is what widgets render.
  const sinceIso = startOfYearIso();
  const days = Math.max(1, Math.ceil((Date.now() - startOfYearMs()) / DAY_MS));
  const windowLabel = `${new Date().getFullYear()} YTD`;

  // Only ticket-reading metrics subscribe to `jira:my-issues`. Every AUTO
  // widget (and every Home `AutoGoalValue`) runs this hook, so an
  // unconditional call cost every Jira-connected user one Jira request per
  // page even with no Jira goal. TICKET_TYPE_SHARE resolves types through
  // its own batched lookup below; LINKAGE_PCT only regex-matches keys in
  // the PR text and needs no Jira call at all.
  const jira = useJiraTickets(metricNeedsJiraTickets(source?.metric));

  // CI/CD events for DEPLOY_FREQUENCY / LEAD_TIME / BUILD_PASS_RATE.
  // The hook itself gates by provider + filter.job/repo and returns
  // an empty list when scope isn't set yet — safe to call
  // unconditionally on every render even when this spec is NOT a
  // CI/CD spec (React hook rules say all hooks run every render).
  const buildEvents = useBuildEventsSince(source, sinceIso);

  const metric = source?.metric;
  const provider = source?.provider || "combined";
  // Optional per-spec repo scope. When `spec.source.filter.repo` is set,
  // the merged-MR list is filtered to only that "owner/name" /
  // "group/project" slug BEFORE the metric math runs. Null/empty leaves
  // the cross-repo behaviour intact (the old default).
  const repoFilter = source?.filter?.repo || null;

  // One pair of merged-list hooks serves merged_count, avg_rounds,
  // median_turnaround, and linkage_pct.
  // A defect found this quarter may be in work merged last year, so defects
  // look a full year back. Same shared fetch either way.
  const isDefects = metric === SOURCE_METRICS.DEFECT_RATE;
  const merged = useMergedByProvider(provider, isDefects ? isoDaysAgo(365) : sinceIso);
  const filteredMerged = repoFilter
    ? filterMrsByRepo(merged.data, repoFilter)
    : merged.data;

  // Window guard: GitLab pages merged MRs by `updated_after` (not a
  // merged-date filter), so a pre-Jan-1 MR that was touched this year
  // leaks into the fetch. Every merged-MR metric must slice to
  // `merged_at` within the YTD window or the counts include prior-year
  // work and never respond to the window at all (the frozen "130/9"
  // first-pass bug). Same guard the evidence page applies in
  // `goal-readings.js`.
  const windowedMerged = filteredMerged
    ? mergedWithin(filteredMerged, days)
    : null;

  // AVG_ROUNDS and FIRST_PASS_RATE read `user_notes_count`, which the
  // GitHub search normaliser fills with issue comments only — hydrate
  // those rows with real review-comment counts (capped N+1, see hook).
  const needsNotes =
    metric === SOURCE_METRICS.AVG_ROUNDS ||
    metric === SOURCE_METRICS.FIRST_PASS_RATE;
  const reviewCounts = useGithubReviewCounts(
    needsNotes ? windowedMerged : null,
  );

  // TICKET_TYPE_SHARE asks Jira what kind of issue each referenced key is
  // (batched, capped — see hook). Skipped for every other metric.
  const issueTypes = useJiraIssueTypes(
    metricNeedsJiraIssueTypes(metric) ? windowedMerged : null,
  );

  // RESTORE_TIME reads the deploys of the dev environments the spec names.
  const environments = useEnvironmentRuns(
    metric === SOURCE_METRICS.RESTORE_TIME ? source.environments : null,
  );

  // DEFECT_RATE reads everyone's fixes in the repos this person ships to.
  // Waits for the whole merged list: half of it would name half the repos.
  const defects = useEscapedDefects(isDefects && !merged.isLoading ? filteredMerged : null);
  const { cleared, isLoading: clearedLoading } = useClearedDefects(isDefects);

  if (!source || !metric) {
    return {
      data: null,
      isLoading: false,
      error: null,
      windowDays: days,
      windowLabel,
      provenance: null,
    };
  }

  // GitHub's PR-notes hydration cap (mirrors useGithubReviewCounts.CAP):
  // rows beyond it keep the search-derived issue-comment counts, which
  // undercount review feedback — the exact bug behind the frozen "130
  // clean / 9 ping-pong" reading.
  const notesNote =
    reviewCounts.beyondCap > 0
      ? `Review comments hydrated for the 30 most recent GitHub PRs; ${reviewCounts.beyondCap} older PR${reviewCounts.beyondCap === 1 ? "" : "s"} still use issue-comment counts (undercounted).`
      : null;

  // Compute-on-demand — cheap, and keeps this file pure-ish.
  if (metric === SOURCE_METRICS.MERGED_COUNT) {
    const count = windowedMerged ? windowedMerged.length : null;
    const trend = windowedMerged
      ? mergedTrend(windowedMerged, 8).map((b) => b.n)
      : [];
    return {
      data: { count, trend, rawMrs: windowedMerged || [] },
      isLoading: merged.isLoading,
      error: merged.error,
      windowDays: days,
      windowLabel,
      provenance: provenanceFor({
        sample: windowedMerged ? windowedMerged.length : null,
        unit: "MRs",
        window: windowLabel,
        fetchedAt: merged.fetchedAt,
        error: merged.error,
      }),
    };
  }

  if (metric === SOURCE_METRICS.AVG_ROUNDS) {
    const mrs = reviewCounts.data || [];
    const value = mrs.length > 0 ? avgReviewerComments(mrs) : null;
    return {
      data: { value, rawMrs: mrs },
      isLoading: merged.isLoading || reviewCounts.isLoading,
      error: merged.error || reviewCounts.error,
      windowDays: days,
      windowLabel,
      provenance: provenanceFor({
        sample: windowedMerged ? mrs.length : null,
        unit: "MRs",
        window: windowLabel,
        fetchedAt: merged.fetchedAt,
        truncated: reviewCounts.beyondCap > 0,
        note: notesNote,
        error: merged.error || reviewCounts.error,
      }),
    };
  }

  if (metric === SOURCE_METRICS.MEDIAN_TURNAROUND) {
    const mrs = windowedMerged || [];
    const median = mrs.length > 0 ? medianTurnaroundDays(mrs) : null;
    const histogram = turnaroundHistogram(mrs);
    return {
      data: { median, histogram, rawMrs: mrs },
      isLoading: merged.isLoading,
      error: merged.error,
      windowDays: days,
      windowLabel,
      provenance: provenanceFor({
        sample: windowedMerged ? mrs.length : null,
        unit: "MRs",
        window: windowLabel,
        fetchedAt: merged.fetchedAt,
        error: merged.error,
      }),
    };
  }

  if (metric === SOURCE_METRICS.LINKAGE_PCT) {
    const mrs = windowedMerged || [];
    const value = mrs.length > 0 ? linkagePct(mrs) : null;
    return {
      data: { ...(value || {}), rawMrs: mrs },
      isLoading: merged.isLoading,
      error: merged.error,
      windowDays: days,
      windowLabel,
      provenance: provenanceFor({
        sample: windowedMerged ? mrs.length : null,
        unit: "MRs",
        window: windowLabel,
        fetchedAt: merged.fetchedAt,
        error: merged.error,
      }),
    };
  }

  if (metric === SOURCE_METRICS.FIRST_PASS_RATE) {
    // FIRST_PASS_RATE reads the same merged-MR list as MERGED_COUNT /
    // LINKAGE_PCT; the metric just slices the array differently
    // (clean ≤1-comment PRs vs. ping-pong ones). Returning the same
    // `{ pct, clean, pingPong, rawMrs }` triple lets the widget render
    // a familiar headline + bar without inventing new shape.
    const mrs = reviewCounts.data || [];
    const value = mrs.length > 0 ? firstPassRatePct(mrs) : null;
    return {
      data: { ...(value || {}), rawMrs: mrs },
      isLoading: merged.isLoading || reviewCounts.isLoading,
      error: merged.error || reviewCounts.error,
      windowDays: days,
      windowLabel,
      provenance: provenanceFor({
        sample: windowedMerged ? mrs.length : null,
        unit: "MRs",
        window: windowLabel,
        fetchedAt: merged.fetchedAt,
        truncated: reviewCounts.beyondCap > 0,
        note: notesNote,
        error: merged.error || reviewCounts.error,
      }),
    };
  }

  if (metric === SOURCE_METRICS.ASSISTED_SHARE) {
    // Adoption is judged per quarter, so the headline is the current one and
    // the earlier quarters ride along. A merge counts on its label or, while
    // the goal watches the defaults, on Claude Code's own signature: tooling
    // signs far more pull requests than anyone remembers to label.
    const quarter = quarterOf();
    const labels = resolveWatchedLabels(source, { assisted: true });
    const signature = watchesSignature(source, { assisted: true });
    const mrs = mergedInQuarter(windowedMerged, quarter);
    return {
      data: {
        ...(assistedSharePct(mrs, labels, { signature }) || {}),
        mode: source.labelMode === "count" ? "count" : "share",
        watchedLabels: labels,
        needsLabels: false,
        signature,
        quarters: assistedByQuarter(windowedMerged, labels, { signature }),
        turnaround: assistedTurnaround(mrs, labels, { signature }),
        rawMrs: mrs,
      },
      isLoading: merged.isLoading,
      error: merged.error,
      windowDays: days,
      windowLabel: quarter.label,
      provenance: provenanceFor({
        sample: windowedMerged ? mrs.length : null,
        unit: "MRs",
        window: quarter.label,
        fetchedAt: merged.fetchedAt,
        truncated: true,
        complete: true,
        note:
          (signature
            ? "counts merged PRs with an assistant label or Claude Code's signature"
            : `counts merged PRs labelled ${labels.join(" / ")}`) +
          "; unmarked assisted work can't be seen, so this is a lower bound",
        error: merged.error,
      }),
    };
  }

  if (metric === SOURCE_METRICS.LABEL_SHARE) {
    // Reads the SAME merged-MR list every other PR metric reads, and looks at
    // the labels that were already riding along on it. That is the whole
    // integration: a label is a claim someone made ON the pull request —
    // assistant tooling stamping its own work, a triage bot marking a bug, a
    // human tagging a hotfix — so any goal phrased "% / how many of my merges
    // were X" is a filter over data this app has fetched since day one. No
    // new provider, token, scope or consent conversation.
    //
    // LABEL_SHARE watches whatever the spec names (`source.labels`) or the
    // user picked (`label_select`, resolved into `source.labels` by the
    // widget before it gets here).
    const mode = source.labelMode === "count" ? "count" : "share";
    const mrs = windowedMerged || [];
    const labels = resolveWatchedLabels(source);
    const value = mrs.length > 0 && labels.length > 0 ? labelSharePct(mrs, labels) : null;
    return {
      data: {
        ...(value || {}),
        mode,
        watchedLabels: labels,
        needsLabels: labels.length === 0,
        rawMrs: mrs,
      },
      isLoading: merged.isLoading,
      error: merged.error,
      windowDays: days,
      windowLabel,
      provenance: provenanceFor({
        sample: windowedMerged ? mrs.length : null,
        unit: "MRs",
        window: windowLabel,
        fetchedAt: merged.fetchedAt,
        // A label only exists where the provider supports one AND someone
        // applied it. An unlabelled merge is indistinguishable from one that
        // didn't qualify, so the number is a FLOOR, never a census — and the
        // grader is told exactly that rather than left to assume.
        truncated: true,
        complete: true,
        note:
          labels.length === 0
            ? "no labels chosen yet — nothing is being counted"
            : "counts merged PRs carrying " +
              labels.join(" / ") +
              "; a qualifying merge that was never labelled cannot be seen, so this is a lower bound",
        error: merged.error,
      }),
    };
  }

  if (metric === SOURCE_METRICS.TICKET_TYPE_SHARE) {
    // The ticket route to "how much of my work was X": a merged PR counts
    // when a Jira key it references resolves to a watched issue type. Same
    // merged list, same window, same repo scope as every other PR metric;
    // the only extra fetch is the batched issue-type lookup.
    const mode = source.labelMode === "count" ? "count" : "share";
    const mrs = issueTypes.data || [];
    const types = parseTicketTypes(source.filter?.ticketType);
    const value = mrs.length > 0 ? ticketTypeSharePct(mrs, types) : null;
    const unresolved = value?.unresolved ?? 0;
    const capNote =
      issueTypes.beyondCap > 0
        ? `issue types resolved for the first 200 Jira keys; ${issueTypes.beyondCap} more left unresolved`
        : null;
    const jiraNote = !issueTypes.connected ? "Jira is not connected, so no key can be typed" : null;
    return {
      data: {
        ...(value || {}),
        mode,
        watchedTypes: types,
        jiraConnected: issueTypes.connected,
        rawMrs: mrs,
      },
      isLoading: merged.isLoading || issueTypes.isLoading,
      error: merged.error || issueTypes.error,
      windowDays: days,
      windowLabel,
      provenance: provenanceFor({
        sample: windowedMerged ? mrs.length : null,
        unit: "MRs",
        window: windowLabel,
        // Issue types are kept for good, so only the PR list says how old this is.
        fetchedAt: merged.fetchedAt,
        // A PR with no key, or a key Jira didn't return, cannot be typed —
        // it is counted in the denominator and reported as unresolved, so
        // the share is a floor over linked work, never a census.
        truncated: true,
        complete: !capNote && !jiraNote,
        note: [
          `counts merged PRs whose Jira ticket is ${types.join(" / ")}`,
          unresolved > 0 ? `${unresolved} merged PR${unresolved === 1 ? "" : "s"} reference no resolvable key` : null,
          capNote,
          jiraNote,
        ]
          .filter(Boolean)
          .join("; "),
        error: merged.error || issueTypes.error,
      }),
    };
  }

  if (isDefects) {
    const quarter = quarterOf();
    const data = defects.data ? escapedDefects({ mrs: filteredMerged, fixes: defects.data, cleared }) : null;
    return {
      data: data && { ...data, gaps: defects.gaps, plainFixes: defects.plainFixes, jiraConnected: defects.jiraConnected },
      isLoading: merged.isLoading || defects.isLoading || clearedLoading,
      error: merged.error || defects.error,
      windowDays: days,
      windowLabel: quarter.label,
      provenance: provenanceFor({
        sample: data ? data.deliverables : null,
        unit: "MRs",
        window: quarter.label,
        fetchedAt: defects.fetchedAt || merged.fetchedAt,
        // Only what someone marked as a defect can be counted.
        truncated: true,
        complete: defects.gaps.length === 0,
        note: [
          ...defects.gaps,
          "counts only fixes marked as a revert, bug or hotfix, so this is the fewest there can be",
        ]
          .join("; "),
        error: merged.error || defects.error,
      }),
    };
  }

  if (metric === SOURCE_METRICS.RESTORE_TIME) {
    const quarter = quarterOf();
    const rows = environments.data;
    const readable = (rows || []).filter((r) => !r.problem);
    const limit = source.target?.op === "<=" ? source.target.value : undefined;
    const summary = rows ? restoreSummary(readable, { limit }) : null;
    return {
      data: rows ? { summary, gaps: restoreGaps(rows), environments: rows, needsScope: false } : { needsScope: !source.environments?.length },
      isLoading: environments.isLoading,
      error: environments.error,
      windowDays: days,
      windowLabel: quarter.label,
      // Nothing is being fetched before setup, so there is no "loading" to show.
      provenance: source.environments?.length ? provenanceFor({
        sample: rows ? (summary?.deploys ?? 0) : null,
        unit: "deploys",
        window: quarter.label,
        fetchedAt: environments.fetchedAt,
        truncated: true,
        complete: restoreGaps(rows).length === 0,
        note:
          restoreGaps(rows).map((gap) => `${gap}; `).join("") +
          "sees outages a failed deploy started, not ones that began between deploys",
        error: environments.error,
      }) : null,
    };
  }

  if (metric === SOURCE_METRICS.DEPLOY_FREQUENCY) {
    // BuildEvent[] from Jenkins (per-job) OR GitHub Actions (per-repo).
    // The hook returns `needsScope: true` until the user picks the
    // job/repo via the Review pane; the widget renders a scope-
    // picker affordance in that case.
    const events = buildEvents.data || [];
    const stats = deployFrequency(events, days);
    return {
      data: {
        ...stats,
        events,
        needsScope: buildEvents.needsScope,
      },
      isLoading: buildEvents.isLoading,
      error: buildEvents.error,
      windowDays: days,
      windowLabel,
      provenance: buildProvenance(buildEvents, events, windowLabel),
    };
  }

  if (metric === SOURCE_METRICS.LEAD_TIME) {
    const events = buildEvents.data || [];
    const stats = leadTimeStats(events, days);
    return {
      data: {
        ...stats,
        events,
        needsScope: buildEvents.needsScope,
      },
      isLoading: buildEvents.isLoading,
      error: buildEvents.error,
      windowDays: days,
      windowLabel,
      provenance: buildProvenance(buildEvents, events, windowLabel),
    };
  }

  if (metric === SOURCE_METRICS.BUILD_PASS_RATE) {
    const events = buildEvents.data || [];
    const stats = buildPassRate(events, days);
    return {
      data: {
        ...stats,
        events,
        needsScope: buildEvents.needsScope,
      },
      isLoading: buildEvents.isLoading,
      error: buildEvents.error,
      windowDays: days,
      windowLabel,
      provenance: buildProvenance(buildEvents, events, windowLabel),
    };
  }

  if (metric === SOURCE_METRICS.TICKET_CYCLE_TIME) {
    // `useJiraTickets()` returns the raw Jira search envelope:
    //   { issues: [...], total, ... }
    // Widgets expect a plain array, so unwrap here. Fall back to [] so
    // downstream `for ... of` never sees the envelope object (which was
    // causing the "tickets is not iterable" widget crash).
    const tickets = Array.isArray(jira.data?.issues) ? jira.data.issues : [];
    // Cycle time uses `resolutiondate − created` for tickets RESOLVED
    // inside the spec window (`sinceIso`). This is the simple MVP cycle
    // time — a richer "in-progress → done" version would need the Jira
    // changelog endpoint, which we don't fetch yet.
    const resolvedInWindow = resolvedTicketsInWindow(tickets, sinceIso);
    const median = medianTicketCycleDays(resolvedInWindow);
    const histogram = ticketCycleHistogram(resolvedInWindow);
    // Jira's fetch is a 50-row sample of the most recently UPDATED
    // tickets, and the JQL excludes tickets resolved >90 days ago — a
    // "YTD" label without this note is exactly the false confidence F5
    // exists to fix.
    const jiraTruncated =
      tickets.length >= 50 ||
      (typeof jira.data?.total === "number" && jira.data.total > tickets.length);
    return {
      data: {
        median,
        histogram,
        resolvedCount: resolvedInWindow.length,
        totalCount: tickets.length,
        tickets,
      },
      isLoading: jira.isLoading,
      error: jira.error,
      windowDays: days,
      windowLabel,
      provenance: provenanceFor({
        sample: jira.data ? resolvedInWindow.length : null,
        unit: "tickets",
        window: windowLabel,
        fetchedAt: jira.fetchedAt,
        truncated: true,
        note: jiraTruncated
          ? "Jira fetch caps at the 50 most recently updated tickets, and tickets resolved more than 90 days ago are excluded — this is a sample, not the full year."
          : "Tickets resolved more than 90 days ago are excluded from the Jira fetch — this may not cover the full year.",
        error: jira.error,
      }),
    };
  }

  return {
    data: null,
    isLoading: false,
    error: new Error(`Unknown metric: ${metric}`),
    windowDays: days,
    windowLabel,
    provenance: null,
  };
}

/**
 * Shared provenance for the three CI/CD metrics: both providers hard-cap
 * at the last 100 builds/runs, so a full page means older activity inside
 * the window was silently dropped.
 */
function buildProvenance(buildEvents, events, windowLabel) {
  // No job or repository picked: there is nothing to say about the data.
  if (buildEvents.needsScope) return null;
  return provenanceFor({
    // "0 builds" only once a fetch answered.
    sample: buildEvents.fetchedAt != null ? events.length : null,
    unit: "builds",
    window: windowLabel,
    fetchedAt: buildEvents.fetchedAt,
    truncated: buildEvents.truncated,
    note: buildEvents.truncated
      ? "Fetch caps at the last 100 builds/runs — older activity inside the window is not counted."
      : null,
    error: buildEvents.error,
  });
}
