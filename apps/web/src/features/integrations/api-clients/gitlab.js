import { proxyFetch } from "./proxy-fetch";
import { readIntegrations } from "../integrations-store";
import { normalizeGitlabMrDetails } from "./gitlab-normalize";

/**
 * Page through a GitLab list endpoint until a short page comes back
 * (fewer than a full page = the last page) or we hit the page ceiling.
 *
 * Mirrors the GitHub `searchIssuesPaginated` fix: the snapshot "merged"
 * count and the weekly buckets in `synthesiseWeek` need the author's FULL
 * backfill window (a year). The previous single `per_page=100` call got
 * fully consumed by the two most recent weeks for a heavy author, so every
 * older week synthesised as 0 merged even though the MRs existed.
 *
 * 10 pages = 1000 MRs, matching GitHub's search ceiling. `buildPath(page)`
 * returns the endpoint path for a given 1-based page. Pages are fetched
 * serially to stay friendly to the proxy's rate limits.
 */
const GL_PER_PAGE = 100;
const GL_MAX_PAGES = 10; // 1000 MRs — matches GitHub's search ceiling
/** A list this long was cut short, on either provider. */
export const LIST_CAP = GL_PER_PAGE * GL_MAX_PAGES;
async function gitlabPaginate(buildPath) {
  const out = [];
  for (let page = 1; page <= GL_MAX_PAGES; page++) {
    const batch = await proxyFetch("gitlab", buildPath(page));
    if (!Array.isArray(batch) || batch.length === 0) break;
    out.push(...batch);
    if (batch.length < GL_PER_PAGE) break;
  }
  return out;
}

export const gitlabApi = {
  me: () => proxyFetch("gitlab", "user"),

  /**
   * Projects the user is a member of, most-recently-active first.
   * Returns "group/project" slugs (lower-cased to match `mrRepo`) —
   * drives the BYO repo picker's option list. One page of 100 is
   * enough for a picker; pagination would just bury the tail.
   */
  myProjects: async () => {
    const projects = await proxyFetch(
      "gitlab",
      "projects?membership=true&per_page=100&order_by=last_activity_at&sort=desc",
    );
    return (Array.isArray(projects) ? projects : [])
      .map((p) => (typeof p?.path_with_namespace === "string" ? p.path_with_namespace.toLowerCase() : null))
      .filter(Boolean);
  },

  /** Every merged MR in one project since a date, ANY author. */
  mergedInProject: (projectId, isoDate) =>
    gitlabPaginate(
      (page) =>
        `projects/${encodeURIComponent(projectId)}/merge_requests?state=merged&updated_after=${encodeURIComponent(isoDate)}&per_page=${GL_PER_PAGE}&page=${page}&order_by=created_at&sort=desc`,
    ),

  /** What an MR changed, and the base commit it was made against. */
  mrChanges: async (projectId, iid) => {
    const mr = await proxyFetch(
      "gitlab",
      `projects/${encodeURIComponent(projectId)}/merge_requests/${encodeURIComponent(iid)}/changes`,
    );
    return {
      baseSha: mr?.diff_refs?.base_sha || null,
      files: (Array.isArray(mr?.changes) ? mr.changes : []).map((c) => ({
        path: c.old_path || c.new_path,
        added: c.new_file === true,
      })),
    };
  },

  /** The last commit, reachable from `sha`, that touched `path`. */
  lastCommitForPath: async (projectId, sha, path) => {
    const qs = new URLSearchParams({ ref_name: sha, path, per_page: "1" });
    const rows = await proxyFetch(
      "gitlab",
      `projects/${encodeURIComponent(projectId)}/repository/commits?${qs}`,
    );
    return rows?.[0]?.id || null;
  },

  /** Merged MRs a commit belongs to. */
  mrsForCommit: async (projectId, sha) => {
    const rows = await proxyFetch(
      "gitlab",
      `projects/${encodeURIComponent(projectId)}/repository/commits/${sha}/merge_requests`,
    );
    return (Array.isArray(rows) ? rows : [])
      .filter((m) => m?.merged_at)
      .map((m) => ({ number: m.iid, title: m.title || "", mergedAt: m.merged_at, url: m.web_url }));
  },

  /**
   * Numeric id for a "group/project" slug, or null when the user can't see it.
   * Looked up by search because the proxy decodes the "%2F" GitLab wants in
   * a slug-addressed path.
   */
  projectIdForSlug: async (slug) => {
    const qs = new URLSearchParams({
      search: slug.split("/").pop(),
      membership: "true",
      simple: "true",
      per_page: "100",
    });
    const rows = await proxyFetch("gitlab", `projects?${qs}`);
    const hit = (Array.isArray(rows) ? rows : []).find(
      (p) => String(p?.path_with_namespace).toLowerCase() === slug.toLowerCase(),
    );
    return hit?.id ?? null;
  },

  /** Deployments to one named environment, newest first. */
  deployments: (projectId, { environment, isoSince }) => {
    const qs = new URLSearchParams({
      environment,
      updated_after: isoSince,
      order_by: "updated_at",
      sort: "desc",
      per_page: String(GL_PER_PAGE),
    });
    return gitlabPaginate((page) => `projects/${projectId}/deployments?${qs}&page=${page}`);
  },

  /** Pipelines on one branch, newest first. */
  pipelines: (projectId, { branch, isoSince }) => {
    const qs = new URLSearchParams({ ref: branch, updated_after: isoSince, per_page: String(GL_PER_PAGE) });
    return gitlabPaginate((page) => `projects/${projectId}/pipelines?${qs}&page=${page}`);
  },

  /** A pipeline's failed jobs, including ones a retry has since replaced. */
  failedJobs: (projectId, pipelineId) =>
    proxyFetch(
      "gitlab",
      `projects/${projectId}/pipelines/${pipelineId}/jobs?include_retried=true&scope[]=failed&per_page=100`,
    ),

  /** Names of a project's environments, for the setup picker. */
  environmentNames: async (projectId) => {
    const rows = await proxyFetch("gitlab", `projects/${projectId}/environments?per_page=100`);
    return (Array.isArray(rows) ? rows : []).map((e) => e?.name).filter(Boolean);
  },

  /** When a file last changed, or `{ missing: true }` when it isn't there. */
  fileStatus: async (projectId, path, ref) => {
    const dir = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
    const tree = new URLSearchParams({ ref, path: dir, per_page: String(GL_PER_PAGE) });
    let files;
    try {
      files = await gitlabPaginate((page) => `projects/${projectId}/repository/tree?${tree}&page=${page}`);
    } catch (err) {
      if (err?.status === 404) return { missing: true };
      throw err;
    }
    if (!files.some((f) => f?.path === path)) return { missing: true };
    const qs = new URLSearchParams({ ref_name: ref, path, per_page: "1" });
    const rows = await proxyFetch("gitlab", `projects/${projectId}/repository/commits?${qs}`);
    return { changedAt: rows?.[0]?.committed_date || null };
  },

  myOpenMRs: () =>
    proxyFetch("gitlab", "merge_requests?scope=created_by_me&state=opened&per_page=50"),

  /** MRs awaiting the current user's review — requires a known username. */
  reviewRequests: () => {
    const username = readIntegrations().gitlab?.username;
    if (!username) {
      throw new Error("GitLab username unknown — reconnect to populate it");
    }
    return proxyFetch(
      "gitlab",
      `merge_requests?reviewer_username=${encodeURIComponent(username)}&state=opened&per_page=50`,
    );
  },

  /**
   * MRs I authored that merged since a given ISO date.
   *
   * Paginated (see `gitlabPaginate`) so heavy authors get their full year
   * of merged MRs, not just the most recent 100. This list drives the
   * snapshot "merged" count and the per-week buckets in `synthesiseWeek`.
   */
  myMergedSince: (isoDate) =>
    gitlabPaginate(
      (page) =>
        `merge_requests?scope=created_by_me&state=merged&updated_after=${encodeURIComponent(isoDate)}&per_page=${GL_PER_PAGE}&page=${page}&order_by=created_at&sort=desc`,
    ),

  /**
   * MRs I authored since a given ISO date, ALL states. Drives CODE_RUBRIC
   * grading (parity with `githubApi.myPrsSince`). Drafts and
   * closed-unmerged MRs are filtered by the grading-list normalizer, so
   * this stays a single paginated query rather than two state-scoped
   * ones. Paginated like myMergedSince.
   */
  myMrsSince: (isoDate) =>
    gitlabPaginate(
      (page) =>
        `merge_requests?scope=created_by_me&created_after=${encodeURIComponent(isoDate)}&per_page=${GL_PER_PAGE}&page=${page}&order_by=created_at&sort=desc`,
    ),

  /** Current user's activity events since a date (yyyy-mm-dd). */
  myEventsSince: (isoDate) =>
    proxyFetch(
      "gitlab",
      `events?after=${encodeURIComponent(isoDate.slice(0, 10))}&per_page=100`,
    ),

  /**
   * MR description + all notes (conversation + inline diff) in one shot,
   * normalized to the SAME shape as `githubApi.pullDetails` so the
   * review-timing + CODE_RUBRIC-grading layers consume both providers
   * identically. `projectId` is the numeric `project_id` and `iid` the
   * per-project MR number — both present natively on the merged-MR list
   * records (see `parseGitlabLocator`).
   *
   * Notes are fetched ascending so they arrive chronologically (the
   * timing math sorts anyway). Single page of 100 mirrors GitHub's
   * pullDetails; system notes (approvals / "added N commits") are
   * dropped in the normalizer.
   */
  mrDetails: async (projectId, iid) => {
    const base = `projects/${encodeURIComponent(projectId)}/merge_requests/${encodeURIComponent(iid)}`;
    const [mr, notes] = await Promise.all([
      proxyFetch("gitlab", base),
      proxyFetch(
        "gitlab",
        `${base}/notes?per_page=100&sort=asc&order_by=created_at`,
      ),
    ]);
    return normalizeGitlabMrDetails(mr, notes);
  },
};
