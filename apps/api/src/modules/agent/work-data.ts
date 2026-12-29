/**
 * The person's real work for the agent's charts: merged pull requests, their
 * tickets and the builds of the repositories they work in. Read with their own
 * stored sign-ins, never saved. Rows are plain facts; explore.ts counts them.
 *
 * A provider that isn't connected or can't be read is named in `notes`, so a
 * missing part is never taken for a zero.
 */

import type { ObjectId } from "mongodb";
import type { Engagement } from "../../db/types.js";
import { readProvider } from "../integrations/proxy.js";

export const WORK_KINDS = ["pull_requests", "tickets", "builds"] as const;
export type WorkKind = (typeof WORK_KINDS)[number];

export interface WorkFact {
  /** When it was merged, finished or started. Null: not finished yet. */
  at: number | null;
  ref: string;
  title: string;
  url: string | null;
  /** The repository; for a ticket its project. */
  repo: string | null;
  labels: string[];
  type: string | null;
  status: string;
  /** From opened to merged or finished; for a build how long it ran. */
  hours: number | null;
}

export interface WorkData {
  facts: WorkFact[];
  /** Everything since then was read. Later than asked when there was too much. */
  since: number;
  notes: string[];
  /** Nothing could be read at all, and why. */
  problem: string | null;
}

type Who = { orgId: ObjectId; userId: ObjectId; engagement?: Engagement | null };
type Read = typeof readProvider;
type Obj = Record<string, unknown>;

const PAGE = 100;
const MAX_PAGES = 4;
/** Repositories whose builds are read when none is named. */
const MAX_REPOS = 4;
const HOUR = 3_600_000;

const obj = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {});
const list = (v: unknown): Obj[] => (Array.isArray(v) ? (v as Obj[]) : []);
const text = (v: unknown) => (typeof v === "string" ? v : "");
const time = (v: unknown) => {
  const ms = Date.parse(text(v));
  return Number.isFinite(ms) ? ms : null;
};
const httpUrl = (v: unknown) => (/^https?:\/\//i.test(text(v)) ? text(v) : null);
const labels = (v: unknown) =>
  (Array.isArray(v) ? v : []).map((l) => (typeof l === "string" ? l : text(obj(l).name)).trim().toLowerCase()).filter(Boolean);
const between = (from: unknown, to: number | null) => {
  const start = time(from);
  return start === null || to === null || to < start ? null : Math.round(((to - start) / HOUR) * 10) / 10;
};
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export function githubPr(it: Obj): WorkFact | null {
  const at = time(obj(it.pull_request).merged_at) ?? time(it.closed_at);
  if (at === null) return null;
  return {
    at, ref: `#${String(it.number ?? "")}`, title: text(it.title), url: httpUrl(it.html_url),
    repo: /\/repos\/([^/]+\/[^/]+)$/.exec(text(it.repository_url))?.[1]?.toLowerCase() ?? null,
    labels: labels(it.labels), type: null, status: "merged", hours: between(it.created_at, at),
  };
}

export function gitlabMr(it: Obj): WorkFact | null {
  const at = time(it.merged_at);
  if (at === null) return null;
  const full = text(obj(it.references).full);
  return {
    at, ref: `!${String(it.iid ?? "")}`, title: text(it.title), url: httpUrl(it.web_url),
    repo: full.includes("!") ? full.slice(0, full.lastIndexOf("!")).toLowerCase() : null,
    labels: labels(it.labels), type: null, status: "merged", hours: between(it.created_at, at),
  };
}

export function jiraTicket(it: Obj): WorkFact | null {
  const key = text(it.key);
  if (!key) return null;
  const f = obj(it.fields);
  const at = time(f.resolutiondate);
  // `self` is the API's address of the ticket; its host is the site's.
  const self = httpUrl(it.self);
  return {
    at, ref: key, title: text(f.summary), url: self ? `${self.split("/rest/")[0]}/browse/${encodeURIComponent(key)}` : null,
    repo: key.split("-")[0]!.toLowerCase(), labels: labels(f.labels), type: text(obj(f.issuetype).name).toLowerCase() || null,
    status: text(obj(f.status).name).toLowerCase() || "unknown", hours: between(f.created, at),
  };
}

const RUN: Record<string, string> = { success: "passed", failure: "failed", timed_out: "failed", startup_failure: "failed", failed: "failed" };

export function githubRun(it: Obj, repo: string): WorkFact | null {
  const at = time(it.run_started_at) ?? time(it.created_at);
  if (at === null) return null;
  const done = text(it.status) === "completed";
  return {
    at, ref: `#${String(it.run_number ?? "")}`, title: text(it.name) || text(it.display_title), url: httpUrl(it.html_url), repo,
    labels: [], type: text(it.head_branch) || null, status: done ? (RUN[text(it.conclusion)] ?? "stopped") : "running",
    hours: done ? between(new Date(at).toISOString(), time(it.updated_at)) : null,
  };
}

export function gitlabPipeline(it: Obj, repo: string): WorkFact | null {
  const at = time(it.created_at);
  if (at === null) return null;
  const status = text(it.status);
  return {
    at, ref: `#${String(it.id ?? "")}`, title: "Pipeline", url: httpUrl(it.web_url), repo, labels: [], type: text(it.ref) || null,
    status: RUN[status] ?? (["running", "pending", "created"].includes(status) ? "running" : "stopped"),
    hours: between(it.created_at, time(it.updated_at)),
  };
}

interface Pages { rows: Obj[]; cut: boolean; connected: boolean }

/** Pages until one isn't full. */
async function paged(page: (n: number) => Promise<Obj[] | null>, max = MAX_PAGES): Promise<Pages> {
  const rows: Obj[] = [];
  for (let n = 1; n <= max; n++) {
    const got = await page(n);
    if (got === null) return { rows, cut: false, connected: false };
    rows.push(...got);
    if (got.length < PAGE) return { rows, cut: false, connected: true };
  }
  return { rows, cut: true, connected: true };
}

interface Source { name: string; load(): Promise<{ facts: WorkFact[]; cut: boolean; connected: boolean }> }

const facts = (p: Pages, map: (o: Obj) => WorkFact | null) => ({
  facts: p.rows.flatMap((r) => map(r) ?? []), cut: p.cut, connected: p.connected,
});

function pullRequests(who: Who, since: number, read: Read): Source[] {
  return [
    {
      name: "GitHub",
      load: async () => facts(await paged(async (n) => {
        const q = new URLSearchParams({ q: `is:pr is:merged author:@me merged:>=${day(since)}`, sort: "updated", order: "desc", per_page: String(PAGE), page: String(n) });
        const r = await read(who, "github", "search/issues", { search: `?${q}` });
        return r && list(obj(r.body).items);
      }), githubPr),
    },
    {
      name: "GitLab",
      load: async () => facts(await paged(async (n) => {
        const q = new URLSearchParams({ scope: "created_by_me", state: "merged", updated_after: new Date(since).toISOString(), order_by: "updated_at", sort: "desc", per_page: String(PAGE), page: String(n) });
        const r = await read(who, "gitlab", "merge_requests", { search: `?${q}` });
        return r && list(r.body);
      }), gitlabMr),
    },
  ];
}

function tickets(who: Who, since: number, read: Read): Source[] {
  return [{
    name: "Jira",
    load: async () => {
      let next: string | undefined;
      const jql = `assignee = currentUser() AND (resolution = Unresolved OR resolutiondate >= "${day(since)}") ORDER BY updated DESC`;
      const fields = ["summary", "status", "issuetype", "labels", "created", "resolutiondate"];
      const p = await paged(async (n) => {
        // Jira Server counts from a start, Jira Cloud hands out a token.
        const from = who.engagement === "crealogix" ? (next ? { nextPageToken: next } : {}) : { startAt: (n - 1) * PAGE };
        const r = await read(who, "jira", "search/jql", { json: { jql, fields, maxResults: PAGE, ...from } });
        next = text(obj(r?.body).nextPageToken) || undefined;
        return r && list(obj(r.body).issues);
      });
      return facts(p, jiraTicket);
    },
  }];
}

function builds(who: Who, since: number, repos: string[], read: Read): Source[] {
  const run = (name: string, one: (repo: string) => Promise<Pages>, map: (o: Obj, repo: string) => WorkFact | null): Source => ({
    name,
    load: async () => {
      const got = await Promise.all(repos.map(async (repo) => {
        // A repository on the other service isn't found here.
        const p = await one(repo).catch((err: Error) => (/ 404$/.test(err.message) ? { rows: [], cut: false, connected: true } : Promise.reject(err)));
        return facts(p, (o) => map(o, repo));
      }));
      return { facts: got.flatMap((g) => g.facts), cut: got.some((g) => g.cut), connected: got.some((g) => g.connected) };
    },
  });
  return [
    run("GitHub Actions", (repo) => paged(async (n) => {
      const q = new URLSearchParams({ per_page: String(PAGE), page: String(n), created: `>=${day(since)}` });
      const r = await read(who, "github", `repos/${repo.split("/").map(encodeURIComponent).join("/")}/actions/runs`, { search: `?${q}` });
      return r && list(obj(r.body).workflow_runs);
    }), githubRun),
    run("GitLab pipelines", (repo) => paged(async (n) => {
      const q = new URLSearchParams({ per_page: String(PAGE), page: String(n), updated_after: new Date(since).toISOString() });
      const r = await read(who, "gitlab", `projects/${encodeURIComponent(repo)}/pipelines`, { search: `?${q}` });
      return r && list(r.body);
    }), gitlabPipeline),
  ];
}

const WORDS: Record<WorkKind, { what: string; connect: string }> = {
  pull_requests: { what: "pull requests", connect: "GitHub or GitLab" },
  tickets: { what: "tickets", connect: "Jira" },
  builds: { what: "builds", connect: "GitHub or GitLab" },
};

const nothing = (since: number, problem: string): WorkData => ({ facts: [], since, notes: [], problem });

export async function loadWork(who: Who, kind: WorkKind, since: number, repos: string[] = [], read: Read = readProvider): Promise<WorkData> {
  const { what, connect } = WORDS[kind];
  const notes: string[] = [];
  let from = repos;
  if (kind === "builds" && from.length === 0) {
    const prs = await loadWork(who, "pull_requests", since, [], read);
    if (prs.problem) return nothing(since, prs.problem.replace("pull requests", what));
    const uses = new Map<string, number>();
    for (const f of prs.facts) if (f.repo) uses.set(f.repo, (uses.get(f.repo) ?? 0) + 1);
    const all = [...uses].sort((a, b) => b[1] - a[1]).map(([r]) => r);
    from = all.slice(0, MAX_REPOS);
    if (from.length === 0) return nothing(since, "No builds to read: there are no merged pull requests in that time to say which repositories are theirs. Name a repository.");
    notes.push(`Builds of ${from.join(", ")}${all.length > from.length ? `, the ${from.length} repositories with the most of their pull requests` : ""}, by anyone.`);
  }
  const sources = kind === "pull_requests" ? pullRequests(who, since, read) : kind === "tickets" ? tickets(who, since, read) : builds(who, since, from, read);
  const got = await Promise.all(sources.map(async (s) => ({ name: s.name, r: await s.load().catch(() => null) })));
  const failed = got.filter((g) => g.r === null).map((g) => g.name);
  const read_ = got.flatMap((g) => (g.r?.connected ? [{ name: g.name, ...g.r }] : []));
  if (read_.length === 0) {
    return nothing(since, failed.length ? `${failed.join(" and ")} couldn't be read just now, so there are no ${what} to count.` : `${connect} isn't connected, so there are no ${what} to count. It is connected in Settings.`);
  }
  if (failed.length) notes.push(`${failed.join(" and ")} couldn't be read, so its ${what} are missing.`);
  let complete = since;
  for (const s of read_.filter((x) => x.cut)) {
    const oldest = Math.min(...s.facts.flatMap((f) => (f.at === null ? [] : [f.at])));
    if (Number.isFinite(oldest)) complete = Math.max(complete, oldest);
    notes.push(`${s.name} has more than could be read: only the newest are here${Number.isFinite(oldest) ? `, from ${day(oldest)}` : ""}.`);
  }
  const all = read_.flatMap((s) => s.facts).filter((f) => f.at === null || f.at >= since);
  return { facts: all.sort((a, b) => (b.at ?? Infinity) - (a.at ?? Infinity)), since: complete, notes, problem: null };
}

const KEEP_MS = 2 * 60_000;
const MAX_KEPT = 200;
const kept = new Map<string, { at: number; data: Promise<WorkData> }>();

/** The same rows again within two minutes, so a filter pressed on a chart doesn't read everything twice. */
export function loadWorkOnce(who: Who, kind: WorkKind, since: number, repos: string[] = []): Promise<WorkData> {
  const key = [who.orgId.toHexString(), who.userId.toHexString(), kind, day(since), ...[...repos].sort()].join("|");
  const old = kept.get(key);
  if (old && Date.now() - old.at < KEEP_MS) return old.data;
  const data = loadWork(who, kind, since, repos);
  kept.delete(key);
  kept.set(key, { at: Date.now(), data });
  if (kept.size > MAX_KEPT) kept.delete(kept.keys().next().value!);
  // One that failed is read again next time.
  data.then((d) => d.problem && kept.delete(key), () => kept.delete(key));
  return data;
}
