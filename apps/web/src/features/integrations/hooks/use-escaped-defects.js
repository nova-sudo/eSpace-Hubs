"use client";

import { useMemo } from "react";
import { useSWRConfig } from "swr";
import { LIST_CAP, githubApi, gitlabApi, jiraApi, normalizeGithubMergedSearch, normalizeGitlabMerged } from "../api-clients";
import { classifyFix, defectGaps, isPlainFix, mrKey, rootCauseFrom } from "../metrics/escaped-defects";
import { mergedInQuarter, quarterOf } from "../metrics/quarter";
import { mrRepo } from "../metrics/repo-filter";
import { mrJiraKeys } from "../metrics/ticket-type";
import { useIntegrations } from "../use-integrations";
import { createPool, readCachedItem, writeCachedItem } from "./per-item-cache";
import { traceOrigin } from "./trace-origin";
import { useJiraIssueTypes } from "./use-jira-issue-types";
import { useSwrIf } from "./use-swr-if";

/**
 * The defect-repairing pull requests merged this quarter in the repos a person
 * ships to, by ANY author, each with the pull request it repairs.
 *
 * Three stages, each its own cached fetch:
 *   1. merged PRs per repo (one GitHub search for all repos, one list per
 *      GitLab project), kept only when they could be a fix;
 *   2. the origin of each fix: up to a dozen small calls, so it is capped,
 *      pooled, and cached per fix for good (a merged PR's base never moves);
 *   3. root causes from Jira, only for fixes of this person's own work whose
 *      pull request gives none.
 *
 * `isLoading` stays true until every stage has answered for every fix. A
 * half-traced list would read as fewer defects than there are, which is the
 * one direction this number must never be wrong in. For the same reason any
 * failed lookup surfaces as `error`.
 *
 * Pass `null` to skip.
 */
const MAX_REPOS = 10;
const MAX_FIXES = 60;
const pool = createPool(4);

/** The fields a fix needs. Raw GitLab rows are too heavy to persist. */
function slim(m) {
  return {
    id: m.source === "gitlab" ? `gl-${m.id}` : m.id,
    source: m.source,
    number: m.number,
    project_id: m.project_id,
    title: m.title || "",
    description: m.description || "",
    source_branch: m.source_branch || "",
    labels: m.labels || [],
    web_url: m.web_url,
    created_at: m.created_at,
    merged_at: m.merged_at,
  };
}

const couldBeFix = (m) => Boolean(classifyFix(m)) || isPlainFix(m) || mrJiraKeys(m).length > 0;

async function fetchCandidates({ githubRepos, gitlabProjects, sinceIso }) {
  const [search, hotfixes, ...projects] = await Promise.all([
    githubRepos.length ? githubApi.mergedInRepos(githubRepos, sinceIso) : [],
    githubRepos.length ? githubApi.mergedInRepos(githubRepos, sinceIso, { head: "hotfix" }) : [],
    ...gitlabProjects.map((id) => pool(() => gitlabApi.mergedInProject(id, sinceIso))),
  ]);
  // Search rows carry no branch name, so hotfix branches come from their own query.
  const onHotfix = new Set(normalizeGithubMergedSearch(hotfixes).map((m) => m.id));
  const rows = [
    ...normalizeGithubMergedSearch(search).map((m) =>
      onHotfix.has(m.id) ? { ...m, source_branch: "hotfix" } : m,
    ),
    ...projects.flatMap(normalizeGitlabMerged),
  ]
    .map(slim)
    .filter(couldBeFix);
  return { rows, listCapped: [search, hotfixes, ...projects].some((list) => list.length >= LIST_CAP) };
}

export function useEscapedDefects(mrs) {
  const { isConnected } = useIntegrations();
  const swrConfig = useSWRConfig();
  const { mutate } = swrConfig;
  const quarter = quarterOf();
  const sinceIso = new Date(quarter.startMs).toISOString();

  const scope = useMemo(() => {
    if (!Array.isArray(mrs)) return null;
    const newest = [...mrs].sort((a, b) => new Date(b.merged_at || 0) - new Date(a.merged_at || 0));
    const repos = new Map();
    for (const m of newest) {
      const repo = mrRepo(m);
      if (repo && !repos.has(`${m.source}:${repo}`)) repos.set(`${m.source}:${repo}`, m);
    }
    const kept = [...repos.entries()].slice(0, MAX_REPOS);
    return {
      githubRepos: kept.filter(([, m]) => m.source === "github").map(([, m]) => mrRepo(m)).sort(),
      gitlabProjects: kept.filter(([, m]) => m.source === "gitlab" && m.project_id != null).map(([, m]) => m.project_id).sort(),
      repoCount: kept.length,
      reposBeyondCap: Math.max(0, repos.size - MAX_REPOS),
      mine: new Set(mrs.map(mrKey).filter(Boolean)),
    };
  }, [mrs]);

  const hasRepos = Boolean(scope && scope.repoCount > 0);
  const candidatesKey = hasRepos
    ? `combined:defect-candidates:${sinceIso}:${[...scope.githubRepos, ...scope.gitlabProjects].join(",")}`
    : null;
  const candidates = useSwrIf(hasRepos, candidatesKey, async () => ({
    key: candidatesKey,
    ...(await fetchCandidates({ ...scope, sinceIso })),
  }));
  // SWR keeps the previous key's data while a new one loads; other repos'
  // fixes are not an answer for these.
  const rows = candidatesKey && candidates.data?.key === candidatesKey ? candidates.data.rows : null;

  const typed = useJiraIssueTypes(rows);

  const { fixes, fixesBeyondCap, plainFixes, unchecked } = useMemo(() => {
    // GitLab lists by last update, so older merges leak in.
    const merged = mergedInQuarter(typed.data, quarterOf());
    const all = merged
      .map((mr) => ({ mr, reason: classifyFix(mr) }))
      .filter((f) => f.reason)
      .sort((a, b) => new Date(b.mr.merged_at) - new Date(a.mr.merged_at));
    return {
      fixes: all.slice(0, MAX_FIXES),
      fixesBeyondCap: Math.max(0, all.length - MAX_FIXES),
      plainFixes: merged.filter((m) => !classifyFix(m) && isPlainFix(m)).length,
      unchecked: merged.filter((m) => !classifyFix(m) && mrJiraKeys(m).length > 0).length,
    };
  }, [typed.data]);

  const originKey = fixes.length
    ? `combined:defect-origins:${fixes.map((f) => f.mr.id).sort().join(",")}`
    : null;
  const origins = useSwrIf(
    Boolean(originKey) && !typed.isLoading,
    originKey,
    async () => {
      const out = {};
      let failure = null;
      await Promise.all(
        fixes.map(async ({ mr }) => {
          const key = `combined:defect-origin:${mr.id}`;
          const cached = readCachedItem(swrConfig, key);
          if (cached !== undefined) {
            out[mr.id] = cached;
            return;
          }
          try {
            out[mr.id] = await pool(() => traceOrigin(mr));
            writeCachedItem(mutate, key, out[mr.id]);
          } catch (err) {
            failure = failure || err;
          }
        }),
      );
      // The traced ones are cached, so a retry only repeats what failed.
      if (failure) throw failure;
      return out;
    },
    { revalidateIfStale: false, shouldRetryOnError: true, errorRetryCount: 2, errorRetryInterval: 60_000 },
  );
  const traced = fixes.every((f) => origins.data?.[f.mr.id] !== undefined);

  const causeKeys = useMemo(() => {
    if (!scope || !traced) return [];
    const keys = fixes
      .filter((f) => scope.mine.has(origins.data[f.mr.id]?.key) && !rootCauseFrom(f.mr.description))
      .flatMap((f) => mrJiraKeys(f.mr));
    return [...new Set(keys)].sort().slice(0, 50);
  }, [scope, traced, fixes, origins.data]);
  const wantsCauses = causeKeys.length > 0 && isConnected("jira");
  const causes = useSwrIf(wantsCauses, wantsCauses ? `jira:root-causes:${causeKeys.join(",")}` : null, async () => {
    const texts = await jiraApi.descriptionsForKeys(causeKeys);
    return Object.fromEntries(causeKeys.map((k) => [k, rootCauseFrom(texts[k]) || ""]));
  });
  const causesReady = !wantsCauses || causeKeys.every((k) => causes.data?.[k] !== undefined);

  const data = useMemo(() => {
    if (!scope || !traced || !causesReady) return null;
    return fixes.map((f) => ({
      ...f,
      origin: origins.data?.[f.mr.id] ?? null,
      rootCause:
        rootCauseFrom(f.mr.description) ||
        mrJiraKeys(f.mr).map((k) => causes.data?.[k]).find(Boolean) ||
        null,
    }));
  }, [scope, traced, causesReady, fixes, origins.data, causes.data]);

  const error = candidates.error || typed.error || origins.error || causes.error || null;
  const ready =
    scope != null && (!hasRepos || (rows != null && !typed.isLoading && data != null));
  return {
    data: ready ? data || [] : null,
    isLoading: Array.isArray(mrs) && !ready && !error,
    error,
    repoCount: scope?.repoCount ?? 0,
    gaps: defectGaps({
      fixesBeyondCap,
      reposBeyondCap: scope?.reposBeyondCap,
      listCapped: rows != null && candidates.data.listCapped === true,
      ticketsUnread: typed.connected ? typed.beyondCap : unchecked,
      jiraConnected: typed.connected,
    }),
    plainFixes,
    jiraConnected: typed.connected,
    fetchedAt: candidates.fetchedAt ?? null,
  };
}
