"use client";

import { environmentName, parseRunbookUrl } from "@espace-devhub/shared/goal-specs";
import { githubActionsApi, githubApi, gitlabApi, jenkinsApi } from "../api-clients";
import {
  normalizeGithubActionsRun,
  normalizeGitlabRun,
  normalizeJenkinsBuild,
} from "../metrics/build-events";
import { quarterOf } from "../metrics/quarter";
import { useIntegrations } from "../use-integrations";
import { DAY_MS } from "./provider-windows";
import { useSwrIf } from "./use-swr-if";

const PROVIDER = { github_actions: "github", gitlab: "gitlab", jenkins: "jenkins" };
const LABEL = { github: "GitHub", gitlab: "GitLab", jenkins: "Jenkins" };

/** Runs start this long before the quarter, so an outage already under way is seen. */
const LEAD_IN_DAYS = 30;

const listed = (rows, normalize, cap) => ({
  events: (Array.isArray(rows) ? rows : []).map(normalize).filter(Boolean),
  truncated: Array.isArray(rows) && rows.length >= cap,
});

async function runsFor(env, isoSince) {
  if (env.provider === "jenkins") {
    const res = await jenkinsApi.buildsForJob(env.job);
    return listed(res?.builds, (b) => normalizeJenkinsBuild(b, env.job), 100);
  }
  if (env.provider === "github_actions") {
    const { runs, truncated } = await githubActionsApi.runsForWorkflow(env.repo, { ...env, isoSince });
    return { ...listed(runs, normalizeGithubActionsRun, Infinity), truncated };
  }
  const id = await gitlabApi.projectIdForSlug(env.repo);
  if (id == null) throw Object.assign(new Error("project not found"), { status: 404 });
  const rows = env.environment
    ? await gitlabApi.deployments(id, { environment: env.environment, isoSince })
    : await gitlabApi.pipelines(id, { branch: env.branch, isoSince });
  return listed(rows, normalizeGitlabRun, 100);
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
 * `data` is one row per environment: `{ name, env, events, truncated, runbook,
 * problem }`. `problem` is set when it can't be read for good (not connected,
 * not found), so the tile can name it. A failure that may pass (rate limit,
 * network) throws instead and leaves the last good answer on screen.
 *
 * Pass null to skip.
 */
export function useEnvironmentRuns(environments) {
  const { isConnected } = useIntegrations();
  const envs = Array.isArray(environments) ? environments : [];
  const isoSince = new Date(quarterOf().startMs - LEAD_IN_DAYS * DAY_MS).toISOString();
  const connected = Object.values(PROVIDER).filter((p) => isConnected(p));
  const key = envs.length
    ? `combined:environment-runs:${isoSince}:${connected.join("+")}:${JSON.stringify(envs)}`
    : null;

  const swr = useSwrIf(Boolean(key), key, async () => {
    const rows = await Promise.all(
      envs.map(async (env) => {
        const row = { name: environmentName(env), env, events: [], truncated: false, runbook: null, problem: null };
        const provider = PROVIDER[env.provider];
        if (!connected.includes(provider)) return { ...row, problem: `${LABEL[provider]} is not connected` };
        try {
          const [runs, runbook] = await Promise.all([runsFor(env, isoSince), runbookFor(env, isConnected)]);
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
