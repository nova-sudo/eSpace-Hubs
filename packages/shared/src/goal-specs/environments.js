/**
 * The dev environments a RESTORE_TIME tracker watches — `source.environments`.
 *
 * One entry is one thing that gets deployed: a GitHub environment (which Vercel
 * and other hosts record their deploys under, as Actions jobs can), a GitHub
 * Actions workflow on a branch, a GitLab environment (or the pipelines of a branch), or a Jenkins
 * job. `runbook` is the web address of a file, so it can live in any repo.
 */

export const ENVIRONMENT_PROVIDERS = Object.freeze(["github", "github_actions", "gitlab", "jenkins"]);
export const MAX_ENVIRONMENTS = 8;

const TEXT_FIELDS = ["repo", "branch", "workflow", "environment", "job", "runbook"];
const FIELDS_BY_PROVIDER = {
  github: ["repo", "environment", "runbook"],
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
  // Only github.com is GitHub here; older GitLab addresses have no "/-/".
  if (!/^(?:www\.)?github\.com$/i.test(u.hostname)) {
    const old = /^\/(.+?)\/blob\/([^/]+)\/(.+)$/.exec(path);
    return old ? { provider: "gitlab", repo: old[1].toLowerCase(), ref: old[2], path: old[3] } : null;
  }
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

/**
 * One distinct name per environment, in order. Two workflows on one branch, or
 * the same repo name under two owners, would otherwise share a name and be
 * blamed for each other's outages.
 */
export function environmentNames(envs) {
  const list = Array.isArray(envs) ? envs : [];
  const short = list.map(environmentName);
  const long = list.map((env, i) =>
    short.indexOf(short[i]) === short.lastIndexOf(short[i])
      ? short[i]
      : [env.repo, env.environment || env.branch, env.workflow].filter(Boolean).join(" · ") || short[i],
  );
  return long.map((name, i) => {
    const nth = long.slice(0, i).filter((n) => n === name).length;
    return nth ? `${name} (${nth + 1})` : name;
  });
}

/**
 * True for the environment Vercel files every branch's preview under. Its
 * records don't say which branch, so one branch's good deploy looks like the
 * repair of another's failed one.
 */
export function mixesBranches(env) {
  return env?.provider === "github" && /^preview\b/i.test(env.environment || "");
}

/** What an entry still needs before it can be read, or null when complete. */
export function environmentGap(env) {
  if (env?.provider === "jenkins") return env.job ? null : "pick a Jenkins job";
  if (!env?.repo) return "pick a repo";
  if (env.provider === "github") return env.environment ? null : "pick a GitHub environment";
  if (env.provider === "github_actions") {
    if (!env.workflow) return "pick the deploy workflow";
    // Without one, a good run on another branch would end this one's outage.
    return env.branch ? null : "name the branch it deploys";
  }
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
