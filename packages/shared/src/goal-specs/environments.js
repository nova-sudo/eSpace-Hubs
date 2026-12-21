/**
 * The dev environments a RESTORE_TIME tracker watches — `source.environments`.
 *
 * One entry is one thing that gets deployed: a GitHub Actions workflow on a
 * branch, a GitLab environment (or the pipelines of a branch), or a Jenkins
 * job. `runbook` is the web address of a file, so it can live in any repo.
 */

export const ENVIRONMENT_PROVIDERS = Object.freeze(["github_actions", "gitlab", "jenkins"]);
export const MAX_ENVIRONMENTS = 8;

const TEXT_FIELDS = ["repo", "branch", "workflow", "environment", "job", "runbook"];
const FIELDS_BY_PROVIDER = {
  github_actions: ["repo", "branch", "workflow", "runbook"],
  gitlab: ["repo", "branch", "environment", "runbook"],
  jenkins: ["job", "runbook"],
};

/**
 * A GitHub or GitLab file address → `{ provider, repo, ref, path }`, or null.
 * `repo` is lower-cased like every other repo slug; the path is not.
 */
export function parseRunbookUrl(url) {
  let u;
  try {
    u = new URL(String(url || "").trim());
  } catch {
    return null;
  }
  if (!/^https?:$/.test(u.protocol)) return null;
  let path;
  try {
    path = decodeURIComponent(u.pathname);
  } catch {
    return null;
  }
  const gitlab = /^\/(.+?)\/-\/blob\/([^/]+)\/(.+)$/.exec(path);
  if (gitlab) return { provider: "gitlab", repo: gitlab[1].toLowerCase(), ref: gitlab[2], path: gitlab[3] };
  const github = /^\/([^/]+\/[^/]+)\/blob\/([^/]+)\/(.+)$/.exec(path);
  if (github) return { provider: "github", repo: github[1].toLowerCase(), ref: github[2], path: github[3] };
  return null;
}

/** What to call an environment on screen and to the grader. */
export function environmentName(env) {
  if (env?.provider === "jenkins") return env.job || "Jenkins job";
  const repo = (env?.repo || "").split("/").pop() || "repo";
  return [repo, env?.environment || env?.branch || env?.workflow].filter(Boolean).join(" · ");
}

/** What an entry still needs before it can be read, or null when complete. */
export function environmentGap(env) {
  if (env?.provider === "jenkins") return env.job ? null : "pick a Jenkins job";
  if (!env?.repo) return "pick a repo";
  if (env.provider === "github_actions") return env.workflow ? null : "pick the deploy workflow";
  return env.environment || env.branch ? null : "name the GitLab environment or a branch";
}

/**
 * Normalise `source.environments`. An incomplete entry is an error rather than
 * something to drop: silently losing one would leave a broken environment out
 * of the number.
 */
export function validateEnvironments(raw, errors) {
  if (raw == null) return [];
  if (!Array.isArray(raw)) {
    errors.push("source.environments: must be a list");
    return [];
  }
  if (raw.length > MAX_ENVIRONMENTS) {
    errors.push(`source.environments: at most ${MAX_ENVIRONMENTS} environments`);
    return [];
  }
  const out = [];
  raw.forEach((item, i) => {
    const at = `Environment ${i + 1}`;
    if (!item || typeof item !== "object" || !ENVIRONMENT_PROVIDERS.includes(item.provider)) {
      errors.push(`${at}: provider must be one of ${ENVIRONMENT_PROVIDERS.join(", ")}`);
      return;
    }
    const env = { provider: item.provider };
    for (const key of TEXT_FIELDS) {
      if (!FIELDS_BY_PROVIDER[env.provider].includes(key) || typeof item[key] !== "string") continue;
      const value = item[key].trim();
      if (value) env[key] = key === "repo" ? value.toLowerCase() : value;
    }
    const gap = environmentGap(env);
    if (gap) errors.push(`${at}: ${gap}`);
    if (env.runbook && !parseRunbookUrl(env.runbook)) {
      errors.push(`${at}: the runbook must be the web address of a file on GitHub or GitLab`);
    }
    out.push(env);
  });
  return out;
}
