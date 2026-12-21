"use client";

import { useSWRConfig } from "swr";
import { environmentNames, parseRunbookUrl } from "@espace-devhub/shared/goal-specs";
import { LIST_CAP, githubActionsApi, githubApi, gitlabApi, jenkinsApi } from "../api-clients";
import {
  normalizeGithubActionsRun,
  normalizeGitlabRun,
  normalizeJenkinsBuild,
  pipelineEvents,
} from "../metrics/build-events";
import { DAY_MS } from "@/lib/date";
import { quarterOf } from "../metrics/quarter";
import { useIntegrations } from "../use-integrations";
import { createPool, readCachedItem, writeCachedItem } from "./per-item-cache";
import { useSwrIf } from "./use-swr-if";

const PROVIDER = { github_actions: "github", gitlab: "gitlab", jenkins: "jenkins" };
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
 * answer is cached for good. `partial` says some could not be looked up.
 */
async function lookUp(items, cache, keyOf, ask) {
  let partial = items.length > MAX_RERUN_LOOKUPS;
  const answers = await Promise.all(
    items.slice(0, MAX_RERUN_LOOKUPS).map(async (item) => {
      const key = `combined:deploy-rerun:${keyOf(item)}`;
      const known = cache.read(key);
      if (known !== undefined) return known;
      try {
        const answer = await pool(() => ask(item));
        cache.write(key, answer);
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
 * runbook, problem }`, names unique. `partial` says some deploys were not looked
 * at. `problem` is set when it can't be read for good (not connected, not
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

/** Deploy workflows (GitHub) or environment names (GitLab) to pick from. */
export function useEnvironmentOptions(env) {
  const { isConnected } = useIntegrations();
  const repo = env?.repo;
  const github = env?.provider === "github_actions" && Boolean(repo) && isConnected("github");
  const gitlab = env?.provider === "gitlab" && Boolean(repo) && isConnected("gitlab");
  const workflows = useSwrIf(github, github ? `gh_actions:workflows:${repo}` : null, () =>
    githubActionsApi.workflows(repo),
  );
  const names = useSwrIf(gitlab, gitlab ? `gitlab:environments:${repo}` : null, async () => {
    const id = await gitlabApi.projectIdForSlug(repo);
    return id == null ? [] : gitlabApi.environmentNames(id);
  });
  return {
    workflows: (github && workflows.data) || [],
    environments: (gitlab && names.data) || [],
  };
}
