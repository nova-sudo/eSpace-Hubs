/**
 * Copies Coolify's finished deploys into GitHub deployments, where the
 * restore-time goal reads them (.github/workflows/coolify-deploys.yml).
 *
 * It reads what Coolify already did, so a deploy started by hand counts like
 * one started by a push. It never starts a deploy. The real start and end
 * go in the payload, because GitHub only knows when the copy was made.
 *
 * The repo is public, and so are its logs and deployments: nothing here prints
 * or saves Coolify's address or its answers.
 */

import { pathToFileURL } from "node:url";

const DAY = 86_400_000;
/** The goal looks at this quarter and the 30 days before it. */
const LOOK_BACK_DAYS = 125;
/** GitHub limits how fast records can be made. The rest go in the next run. */
const MAX_PER_RUN = 30;
const PAGE = 100;
const MAX_PAGES = 20;

const RESULT = { finished: "success", failed: "failure" };

/** Coolify's times are UTC, with or without saying so. */
export function utc(text) {
  const s = String(text ?? "").trim().replace(" ", "T");
  return Date.parse(/(z|[+-]\d{2}:?\d{2})$/i.test(s) ? s : `${s}Z`);
}

/** One Coolify deployment as a record to make, or null when it says nothing about the live app. */
export function recordOf(d) {
  const state = RESULT[d?.status];
  // A pull request's preview isn't the app, and a restart deploys nothing.
  if (!state || !d.deployment_uuid || Number(d.pull_request_id) > 0 || d.restart_only) return null;
  const start = utc(d.created_at);
  const end = utc(d.finished_at || d.updated_at);
  if (!Number.isFinite(start) || !(end >= start)) return null;
  return {
    id: d.deployment_uuid,
    state,
    ref: /^[0-9a-f]{40}$/i.test(d.commit ?? "") ? d.commit : null,
    startedAt: new Date(start).toISOString(),
    finishedAt: new Date(end).toISOString(),
  };
}

const payloadOf = (deployment) => {
  if (typeof deployment.payload !== "string") return deployment.payload;
  try {
    return JSON.parse(deployment.payload);
  } catch {
    return null;
  }
};

/** What isn't on GitHub yet, oldest first, so the newest record is the newest deploy. */
export function missing(coolify, github, now = Date.now()) {
  const known = new Set(github.map((d) => payloadOf(d)?.coolify).filter(Boolean));
  return coolify
    .map(recordOf)
    .filter((r) => r && !known.has(r.id) && Date.parse(r.startedAt) >= now - LOOK_BACK_DAYS * DAY)
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
}

function client(name, base, headers) {
  return async (path, { method = "GET", body } = {}) => {
    let res;
    try {
      res = await fetch(base + path, {
        method,
        headers: { accept: "application/json", ...(body ? { "content-type": "application/json" } : {}), ...headers },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(30_000),
      });
    } catch {
      throw new Error(`${name} didn't answer.`);
    }
    if (!res.ok) throw Object.assign(new Error(`${name} answered ${res.status}.`), { status: res.status });
    return res.status === 204 ? null : res.json();
  };
}

async function pages(read) {
  const all = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const rows = await read(page);
    all.push(...rows);
    if (rows.length < PAGE) break;
  }
  return all;
}

async function save(github, environment, branch, r) {
  const create = (ref) =>
    github("/deployments", {
      method: "POST",
      body: {
        ref,
        environment,
        auto_merge: false,
        required_contexts: [],
        description: "Deployed by Coolify",
        payload: { coolify: r.id, startedAt: r.startedAt, finishedAt: r.finishedAt },
      },
    });
  let made;
  try {
    made = await create(r.ref ?? branch);
  } catch (err) {
    // The commit is gone, after a force-push for example.
    if (err.status !== 422 || !r.ref) throw err;
    made = await create(branch);
  }
  try {
    await github(`/deployments/${made.id}/statuses`, { method: "POST", body: { state: r.state, auto_inactive: false } });
  } catch (err) {
    // Without a result it would look like a deploy that never ends, and the next run would skip it.
    await github(`/deployments/${made.id}`, { method: "DELETE" }).catch(() => {});
    throw err;
  }
}

/** `apps`: `{ environment, uuid }[]`. Returns how many were saved per environment. */
export async function copyDeploys({ apps, coolifyUrl, coolifyToken, githubApi, githubToken, repo, branch }) {
  const coolify = client("Coolify", `${coolifyUrl.replace(/\/+$/, "").replace(/\/api\/v1$/, "")}/api/v1`, { authorization: `Bearer ${coolifyToken}` });
  const github = client("GitHub", `${githubApi}/repos/${repo}`, { authorization: `Bearer ${githubToken}`, "x-github-api-version": "2022-11-28" });
  const saved = {};
  for (const { environment, uuid } of apps) {
    const [theirs, ours] = await Promise.all([
      pages(async (p) => (await coolify(`/deployments/applications/${encodeURIComponent(uuid)}?skip=${p * PAGE}&take=${PAGE}`)).deployments ?? []),
      pages((p) => github(`/deployments?environment=${encodeURIComponent(environment)}&per_page=${PAGE}&page=${p + 1}`)),
    ]);
    const todo = missing(theirs, ours);
    for (const r of todo.slice(0, MAX_PER_RUN)) await save(github, environment, branch, r);
    saved[environment] = Math.min(todo.length, MAX_PER_RUN);
    console.log(`${environment}: ${saved[environment]} saved, ${todo.length - saved[environment]} left for the next run.`);
  }
  return saved;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const env = process.env;
  const needed = ["COOLIFY_URL", "COOLIFY_TOKEN", "COOLIFY_WEB_UUID", "COOLIFY_API_UUID"];
  const absent = needed.filter((k) => !env[k]);
  if (absent.length) {
    console.error(`Not set up yet: ${absent.join(", ")}. See docs/deployment-coolify.md.`);
    // Before anyone starts the setup, a failure twice an hour would only be noise.
    process.exit(absent.length === needed.length ? 0 : 1);
  }
  copyDeploys({
    apps: [
      { environment: "coolify-web", uuid: env.COOLIFY_WEB_UUID },
      { environment: "coolify-api", uuid: env.COOLIFY_API_UUID },
    ],
    coolifyUrl: env.COOLIFY_URL,
    coolifyToken: env.COOLIFY_TOKEN,
    githubApi: env.GITHUB_API_URL,
    githubToken: env.GITHUB_TOKEN,
    repo: env.GITHUB_REPOSITORY,
    branch: env.DEPLOY_BRANCH,
  }).catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
