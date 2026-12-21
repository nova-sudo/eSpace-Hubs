"use client";

import { useSWRConfig } from "swr";
import { environmentNames, parseRunbookUrl } from "@espace-devhub/shared/goal-specs";
import { LIST_CAP, githubActionsApi, githubApi, gitlabApi, jenkinsApi } from "../api-clients";
import {
  deploymentEvents,
  normalizeGithubActionsRun,
  normalizeGitlabRun,
  normalizeJenkinsBuild,
  pipelineEvents,
} from "../metrics/build-events";
import { DAY_MS } from "@/lib/date";
import { byActivity } from "../metrics/restore-time";
import { quarterOf } from "../metrics/quarter";
import { useIntegrations } from "../use-integrations";
import { createPool, readCachedItem, writeCachedItem } from "./per-item-cache";
import { useSwrIf } from "./use-swr-if";

const PROVIDER = { github: "github", github_actions: "github", gitlab: "gitlab", jenkins: "jenkins" };
const LABEL = { github: "GitHub", gitlab: "GitLab", jenkins: "Jenkins" };

/** Runs start this long before the quarter, so an outage already under way is seen. */
const LEAD_IN_DAYS = 30;

const listed = (rows, normalize, cap) => ({
  events: (Array.isArray(rows) ? rows : []).map(normalize).filter(Boolean),
  truncated: Array.isArray(rows) && rows.length >= cap,
});

/** Extra look-ups per environment, to find failures a re-run has painted over. */
const MAX_RERUN_LOOKUPS = 200;
const pool = createPool(4);
const pick = (row, keys) => Object.fromEntries(keys.map((k) => [k, row?.[k]]));

/**
 * `ask` for each item, newest first. A finished attempt never changes, so each
 * answer is cached for good, unless `isFinal` says it still can. `partial` says
 * some could not be looked up.
 */
async function lookUp(items, cache, keyOf, ask, isFinal = () => true) {
  let partial = items.length > MAX_RERUN_LOOKUPS;
  const answers = await Promise.all(
    items.slice(0, MAX_RERUN_LOOKUPS).map(async (item) => {
      const key = `combined:deploy-rerun:${keyOf(item)}`;
      const known = cache.read(key);
      if (known !== undefined) return known;
      try {
        const answer = await pool(() => ask(item));
        if (isFinal(answer)) cache.write(key, answer);
        return answer;
      } catch (err) {
        if (err?.status !== 404 || err.rateLimited) throw err;
        partial = true;
        return null;
      }
    }),
  );
  return { answers, partial };
}

const ATTEMPT_FIELDS = ["id", "run_started_at", "created_at", "updated_at", "status", "conclusion", "head_branch", "name", "html_url"];
const JOB_FIELDS = ["status", "allow_failure", "created_at", "finished_at"];

/** Every attempt of every run. A re-run replaces the failed run it repeats. */
async function githubEvents(env, isoSince, cache) {
  const { runs, truncated } = await githubActionsApi.runsForWorkflow(env.repo, { ...env, isoSince });
  const earlier = runs.flatMap((run) =>
    Array.from({ length: Math.max(0, (run.run_attempt || 1) - 1) }, (_, i) => ({ id: run.id, attempt: i + 1 })),
  );
  const { answers, partial } = await lookUp(
    earlier,
    cache,
    (e) => `github:${env.repo}:${e.id}:${e.attempt}`,
    async (e) => pick(await githubActionsApi.runAttempt(env.repo, e.id, e.attempt), ATTEMPT_FIELDS),
  );
  return { ...listed([...runs, ...answers], normalizeGithubActionsRun, Infinity), truncated, partial };
}

/** Deployments to a GitHub environment. The result is on a separate record. */
async function githubDeployments(env, isoSince, cache) {
  const { rows, truncated, lastDeployAt } = await githubActionsApi.deployments(env.repo, { ...env, isoSince });
  const { answers, partial } = await lookUp(
    rows,
    cache,
    (d) => `github-deployment:${env.repo}:${d.id}`,
    async (d) =>
      (await githubActionsApi.deploymentStatuses(env.repo, d.id)).map((s) => pick(s, ["state", "created_at", "log_url"])),
    // A failed or running one can still be repaired in place.
    (statuses) => statuses.some((s) => s.state === "success"),
  );
  return { events: rows.flatMap((d, i) => deploymentEvents(d, answers[i])), truncated, partial, lastDeployAt };
}

/** A branch's pipelines, with the failures a retry has since turned green. */
async function pipelineRuns(projectId, env, isoSince, cache) {
  const pipelines = await gitlabApi.pipelines(projectId, { branch: env.branch, isoSince });
  const green = pipelines.filter((p) => p.status === "success" || p.status === "running");
  const { answers, partial } = await lookUp(
    green,
    cache,
    (p) => `gitlab:${projectId}:${p.id}:${p.updated_at}`,
    async (p) => (await gitlabApi.failedJobs(projectId, p.id)).map((j) => pick(j, JOB_FIELDS)),
  );
  const failedJobs = new Map(green.map((p, i) => [p.id, answers[i]]));
  return {
    events: pipelines.flatMap((p) => pipelineEvents(p, failedJobs.get(p.id))),
    truncated: pipelines.length >= LIST_CAP,
    partial,
  };
}

async function runsFor(env, isoSince, cache) {
  if (env.provider === "jenkins") {
    const res = await jenkinsApi.buildsForJob(env.job);
    return listed(res?.builds, (b) => normalizeJenkinsBuild(b, env.job), 100);
  }
  if (env.provider === "github") return githubDeployments(env, isoSince, cache);
  if (env.provider === "github_actions") return githubEvents(env, isoSince, cache);
  const id = await gitlabApi.projectIdForSlug(env.repo);
  if (id == null) throw Object.assign(new Error("project not found"), { status: 404 });
  if (!env.environment) return pipelineRuns(id, env, isoSince, cache);
  return listed(await gitlabApi.deployments(id, { environment: env.environment, isoSince }), normalizeGitlabRun, LIST_CAP);
}

async function runbookFor(env, isConnected) {
  const file = parseRunbookUrl(env.runbook);
  if (!file) return null;
  if (!isConnected(file.provider)) return { unread: true };
  if (file.provider === "github") return githubApi.fileStatus(file.repo, file.path, file.ref);
  const id = await gitlabApi.projectIdForSlug(file.repo);
  return id == null ? { unread: true } : gitlabApi.fileStatus(id, file.path, file.ref);
}

/**
 * Deploy runs and runbook status for each dev environment.
 *
 * `data` is one row per environment: `{ name, env, events, truncated, partial,
 * runbook, problem, lastDeployAt? }`, names unique. `partial` says some deploys
 * were not looked at. `lastDeployAt` is known for GitHub environments only. `problem` is set when it can't be read for good (not connected, not
 * found), so the tile can name it. A failure that may pass (rate limit,
 * network) throws instead and leaves the last good answer on screen.
 *
 * Pass null to skip.
 */
export function useEnvironmentRuns(environments) {
  const { isConnected } = useIntegrations();
  const swrConfig = useSWRConfig();
  const envs = Array.isArray(environments) ? environments : [];
  const isoSince = new Date(quarterOf().startMs - LEAD_IN_DAYS * DAY_MS).toISOString();
  const connected = Object.values(PROVIDER).filter((p) => isConnected(p));
  const key = envs.length
    ? `combined:environment-runs:${isoSince}:${connected.join("+")}:${JSON.stringify(envs)}`
    : null;

  const swr = useSwrIf(Boolean(key), key, async () => {
    const names = environmentNames(envs);
    const cache = {
      read: (k) => readCachedItem(swrConfig, k),
      write: (k, value) => writeCachedItem(swrConfig.mutate, k, value),
    };
    const rows = await Promise.all(
      envs.map(async (env, i) => {
        const row = { name: names[i], env, events: [], truncated: false, partial: false, runbook: null, problem: null };
        const provider = PROVIDER[env.provider];
        if (!connected.includes(provider)) return { ...row, problem: `${LABEL[provider]} is not connected` };
        try {
          const [runs, runbook] = await Promise.all([runsFor(env, isoSince, cache), runbookFor(env, isConnected)]);
          return { ...row, ...runs, runbook };
        } catch (err) {
          if (err?.status === 404 && !err.rateLimited) {
            return { ...row, problem: `not found on ${LABEL[provider]}, or no access to it` };
          }
          throw err;
        }
      }),
    );
    return { key, rows };
  });
  // SWR keeps the previous key's data while a new one loads. After an edit
  // that is another set of environments, so it doesn't count as an answer.
  const data = key && swr.data?.key === key ? swr.data.rows : undefined;
  return {
    data,
    isLoading: Boolean(key) && !data && !swr.error,
    error: swr.error || null,
    fetchedAt: swr.fetchedAt ?? null,
  };
}

/**
 * Environment names (GitHub, GitLab) or deploy workflows (GitHub Actions) to
 * pick from. An environment is `{ name, idle }`: `idle` when none of the repo's
 * latest deploys went to it, so it is likely a retired name. `noneFound` says the repo was read and has nothing to pick.
 */
export function useEnvironmentOptions(env) {
  const { isConnected } = useIntegrations();
  const repo = env?.repo;
  const actions = env?.provider === "github_actions" && Boolean(repo) && isConnected("github");
  const github = env?.provider === "github" && Boolean(repo) && isConnected("github");
  const gitlab = env?.provider === "gitlab" && Boolean(repo) && isConnected("gitlab");
  const workflows = useSwrIf(actions, actions ? `gh_actions:workflows:${repo}` : null, () =>
    githubActionsApi.workflows(repo),
  );
  const githubNames = useSwrIf(github, github ? `github:environment-activity:${repo}` : null, async () => {
    const [names, deployments] = await Promise.all([
      githubActionsApi.environmentNames(repo),
      // Only sorts the list, so a failure must not empty it.
      githubActionsApi.latestDeployments(repo).catch(() => null),
    ]);
    return byActivity(names, deployments);
  });
  const gitlabNames = useSwrIf(gitlab, gitlab ? `gitlab:environment-activity:${repo}` : null, async () => {
    const id = await gitlabApi.projectIdForSlug(repo);
    return id == null ? [] : byActivity(await gitlabApi.environmentNames(id), null);
  });
  const list = actions ? workflows : github ? githubNames : gitlabNames;
  // The previous repo's list stays while the next one loads; it isn't this one's.
  const read = list.fetchedAt != null && Array.isArray(list.data);
  const options = read ? list.data : [];
  return {
    workflows: actions ? options : [],
    environments: actions ? [] : options,
    noneFound: read && options.length === 0,
  };
}
