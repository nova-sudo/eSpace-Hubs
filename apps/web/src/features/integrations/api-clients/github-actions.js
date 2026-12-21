import { proxyFetch } from "./proxy-fetch";

/**
 * GitHub Actions REST client.
 *
 * Re-uses the same encrypted-proxy path as the rest of the GitHub
 * integration (`/api/v1/integrations/proxy/github/...`), but hits the
 * Actions endpoints. The GitHub OAuth `repo` scope already grants
 * read on workflow runs — no new auth flow.
 *
 * Why a separate client file vs. piling onto `github.js`:
 *   - The Actions REST surface is its own conceptual area (runs,
 *     workflows, artifacts) that the AUTO widgets only care about
 *     in aggregate. Splitting it keeps PR-flavoured fetches (PRs,
 *     events) out of D3 widget code paths.
 *   - When we later add a /actions hook chain (in-flight indicator,
 *     latest-run-per-branch chip, etc.) it lives next to this file
 *     instead of bloating github.js further.
 *
 * Scope: per-repo. GitHub doesn't expose an "all my workflow runs"
 * endpoint — runs are always scoped to one owner/name. The hook
 * gates on `source.filter.repo` being set; until the user picks a
 * repo the widget renders a "needs repo scope" placeholder.
 */
export const githubActionsApi = {
  /**
   * Workflow runs for a single repo, newest first, optionally
   * filtered by `created:>=YYYY-MM-DD`. Returns the raw GitHub
   * envelope `{ total_count, workflow_runs: [...] }`.
   *
   * Page size capped at 100 (GitHub's max). For a 30/90-day window
   * with multiple-per-day deploys that's enough; if a repo blows
   * past 100 runs in the window we'll add pagination later — the
   * trim-by-timestamp in the metric layer keeps it honest in the
   * meantime.
   *
   * The `repo` argument must be `"owner/name"`. The function
   * intentionally doesn't accept owner+name pairs separately —
   * matching the `mrRepo()` slug shape from the Phase B repo-filter
   * module so the same slug can drive both PR-based and Actions
   * widgets.
   */
  workflowRunsForRepo: (repo, isoSince) => {
    const slug = String(repo || "").trim();
    if (!slug) {
      return Promise.reject(
        new Error("github_actions: repo slug is required"),
      );
    }
    const params = new URLSearchParams({ per_page: "100" });
    if (isoSince) {
      // The API takes `created:>=...`. Pre-encoding the colon trips
      // up the proxy on some setups, so let URLSearchParams handle
      // the escaping.
      params.set("created", `>=${isoSince}`);
    }
    return proxyFetch(
      "github",
      `repos/${encodeURI(slug)}/actions/runs?${params.toString()}`,
    );
  },

  /**
   * Every run of ONE workflow since a date, newest first, across pages.
   * `workflow` is the workflow's file name. Capped at 5 pages; `truncated`
   * says older runs were left out.
   */
  runsForWorkflow: async (repo, { workflow, branch, isoSince }) => {
    const MAX_PAGES = 5;
    const runs = [];
    for (let page = 1; page <= MAX_PAGES; page++) {
      const qs = new URLSearchParams({ per_page: "100", page: String(page), created: `>=${isoSince.slice(0, 10)}` });
      if (branch) qs.set("branch", branch);
      const res = await proxyFetch(
        "github",
        `repos/${encodeURI(repo)}/actions/workflows/${encodeURIComponent(workflow)}/runs?${qs}`,
      );
      const batch = Array.isArray(res?.workflow_runs) ? res.workflow_runs : [];
      runs.push(...batch);
      if (batch.length < 100) return { runs, truncated: false };
    }
    return { runs, truncated: true };
  },

  /** One earlier attempt of a re-run workflow run; the run itself shows only the last. */
  runAttempt: (repo, runId, attempt) =>
    proxyFetch("github", `repos/${encodeURI(repo)}/actions/runs/${runId}/attempts/${attempt}`),

  /**
   * Deployments to one named environment since a date, newest first. The API
   * has no date filter, so this walks back until it passes the date. Capped at
   * 5 pages; `truncated` says older ones were left out. `lastDeployAt` is the
   * newest of all, even before the date.
   */
  deployments: async (repo, { environment, isoSince }) => {
    const MAX_PAGES = 5;
    const since = Date.parse(isoSince);
    const rows = [];
    let lastDeployAt = null;
    for (let page = 1; page <= MAX_PAGES; page++) {
      const qs = new URLSearchParams({ environment, per_page: "100", page: String(page) });
      const res = await proxyFetch("github", `repos/${encodeURI(repo)}/deployments?${qs}`);
      const batch = Array.isArray(res) ? res : [];
      if (page === 1) lastDeployAt = batch[0]?.created_at ?? null;
      const inRange = batch.filter((d) => Date.parse(d.created_at) >= since);
      rows.push(...inRange);
      if (batch.length < 100 || inRange.length < batch.length) return { rows, truncated: false, lastDeployAt };
    }
    return { rows, truncated: true, lastDeployAt };
  },

  /** Everything reported about one deployment: whether it worked, and when. */
  deploymentStatuses: (repo, id) =>
    proxyFetch("github", `repos/${encodeURI(repo)}/deployments/${id}/statuses?per_page=100`),

  /** Names of a repo's environments, for the setup picker. */
  environmentNames: async (repo) => {
    const res = await proxyFetch("github", `repos/${encodeURI(repo)}/environments?per_page=100`);
    return (Array.isArray(res?.environments) ? res.environments : []).map((e) => e?.name).filter(Boolean);
  },

  /** The repo's latest deployments, whatever they went to. */
  latestDeployments: (repo) => proxyFetch("github", `repos/${encodeURI(repo)}/deployments?per_page=100`),

  /** A repo's workflows as `{ file, name }`, for the setup picker. */
  workflows: async (repo) => {
    const res = await proxyFetch("github", `repos/${encodeURI(repo)}/actions/workflows?per_page=100`);
    return (Array.isArray(res?.workflows) ? res.workflows : [])
      .map((w) => ({ file: String(w?.path || "").split("/").pop(), name: w?.name || "" }))
      .filter((w) => w.file);
  },
};
