/**
 * Narrow re-export module that gives `use-data-source.js` one place to
 * pick up every integration hook + pure metric function it needs. Keeps
 * the real `@/features/integrations` barrel intact (its feature code
 * imports from there) and lets the data-source layer evolve without
 * polluting integration internals.
 *
 * Do NOT import from `@/features/integrations` directly inside widgets.
 * Widgets should only ever touch `useDataSource()`.
 */

export {
  useCombinedMergedSince,
  useGitlabMergedSince,
  useGithubMergedSince,
  useJiraTickets,
  useBuildEventsSince,
  useJenkinsJobs,
  useGithubReviewCounts,
  avgReviewerComments,
  linkagePct,
  firstPassRatePct,
  assistedSharePct,
  DEFAULT_ASSISTED_LABELS,
  labelSharePct,
  resolveWatchedLabels,
  watchesSignature,
  assistedByQuarter,
  assistedTurnaround,
  mergedInQuarter,
  quarterOf,
  ticketTypeSharePct,
  parseTicketTypes,
  useJiraIssueTypes,
  useEscapedDefects,
  useEnvironmentRuns,
  restoreGaps,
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
  listReposFromMrs,
  deployFrequency,
  leadTimeStats,
  buildPassRate,
} from "@/features/integrations";

export { useClearedDefects } from "@/features/goal-claims";
export { SOURCE_METRICS } from "@/features/goal-specs";
