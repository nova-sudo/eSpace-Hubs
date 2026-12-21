const CI_METRICS = new Set(["deploy_frequency", "lead_time", "build_pass_rate"]);
const PR_METRICS = new Set([
  "merged_count",
  "avg_rounds",
  "median_turnaround",
  "linkage_pct",
  "first_pass_rate",
  "assisted_share",
  "label_share",
  "ticket_type_share",
  "defect_rate",
]);

/**
 * The source for a newly picked widget. What the person already chose is kept
 * where it still applies: the repo between pull request metrics, the provider
 * and its job or repo between CI metrics.
 *
 * @param next  the new widget's default source
 * @param prev  the source it replaces, if any
 */
export function switchSource(next, prev) {
  if (!prev) return next;
  if (next.metric === prev.metric) return prev;
  if (CI_METRICS.has(next.metric) && CI_METRICS.has(prev.metric)) {
    return { ...next, provider: prev.provider, ...(prev.filter ? { filter: prev.filter } : {}) };
  }
  if (PR_METRICS.has(next.metric) && PR_METRICS.has(prev.metric)) {
    return { ...next, provider: prev.provider, ...(prev.filter?.repo ? { filter: { repo: prev.filter.repo } } : {}) };
  }
  return next;
}
