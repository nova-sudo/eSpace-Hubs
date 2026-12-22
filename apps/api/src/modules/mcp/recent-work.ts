/**
 * The user's recently merged pull requests, read with their own stored
 * tokens, so evidence, repositories and labels can be picked in chat
 * instead of typed. Ids and refs match the website's evidence picker
 * (`mr-gh-<id>`, `!123`), so a PR starred from either place is one star.
 *
 * Read-only. A provider that isn't connected is skipped; one that fails is
 * named in `unavailable` and never fails the call. Nothing upstream (body,
 * header, token) is echoed in an error.
 */

import type { ObjectId } from "mongodb";
import { DEFAULT_ENGAGEMENT, type Engagement } from "../../db/types.js";
import { loadDecryptedTokens } from "../integrations/controller.js";
import { resolveBaseUrl } from "../integrations/query-runner.js";

export interface WorkItem {
  /** Evidence id, the same one the website uses. */
  id: string;
  kind: "merged-pr";
  ref: string;
  title: string;
  repo: string | null;
  url: string | null;
  mergedAt: string;
  labels: string[];
}

export interface RecentWork {
  items: WorkItem[];
  /** Repositories and labels seen on those pull requests, most used first. */
  repos: string[];
  labels: string[];
  connected: string[];
  unavailable: string[];
}

export const NO_WORK: RecentWork = { items: [], repos: [], labels: [], connected: [], unavailable: [] };

const TIMEOUT_MS = 8_000;
const PER_PAGE = 50;

type Obj = Record<string, unknown>;
const text = (v: unknown) => (typeof v === "string" ? v : "");
const labelsOf = (v: unknown): string[] =>
  (Array.isArray(v) ? v : [])
    .map((l) => (typeof l === "string" ? l : text((l as Obj | null)?.name)))
    .filter(Boolean)
    .map((l) => l.toLowerCase());
const httpUrl = (v: unknown) => (/^https?:\/\//i.test(text(v)) ? text(v) : null);

export function fromGithubSearch(body: unknown): WorkItem[] {
  const items = (body as { items?: unknown } | null)?.items;
  return (Array.isArray(items) ? (items as Obj[]) : []).flatMap((it) => {
    const mergedAt = text((it.pull_request as Obj | undefined)?.merged_at) || text(it.closed_at);
    if (!mergedAt || typeof it.id !== "number" || typeof it.number !== "number") return [];
    return [{
      id: `mr-gh-${it.id}`,
      kind: "merged-pr" as const,
      ref: `!${it.number}`,
      title: text(it.title),
      repo: /\/repos\/([^/]+\/[^/]+)$/.exec(text(it.repository_url))?.[1]?.toLowerCase() ?? null,
      url: httpUrl(it.html_url),
      mergedAt,
      labels: labelsOf(it.labels),
    }];
  });
}

export function fromGitlabList(body: unknown): WorkItem[] {
  return (Array.isArray(body) ? (body as Obj[]) : []).flatMap((it) => {
    const mergedAt = text(it.merged_at);
    if (!mergedAt || typeof it.id !== "number" || typeof it.iid !== "number") return [];
    const full = text((it.references as Obj | undefined)?.full);
    return [{
      id: `mr-${it.id}`,
      kind: "merged-pr" as const,
      ref: `!${it.iid}`,
      title: text(it.title),
      repo: full.includes("!") ? full.slice(0, full.lastIndexOf("!")).toLowerCase() : null,
      url: httpUrl(it.web_url),
      mergedAt,
      labels: labelsOf(it.labels),
    }];
  });
}

function byUse(values: string[]): string[] {
  const n = new Map<string, number>();
  for (const v of values) n.set(v, (n.get(v) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([v]) => v);
}

export interface RecentWorkDeps {
  loadTokens?: typeof loadDecryptedTokens;
  fetchImpl?: typeof fetch;
}

export async function loadRecentWork(
  who: { orgId: ObjectId; userId: ObjectId; engagement?: Engagement | null },
  since: Date,
  deps: RecentWorkDeps = {},
): Promise<RecentWork> {
  const loadTokens = deps.loadTokens ?? loadDecryptedTokens;
  const doFetch = deps.fetchImpl ?? fetch;
  const day = since.toISOString().slice(0, 10);
  const accept = { "User-Agent": "espace-devhub" };

  const sources = [
    {
      name: "GitHub",
      providerId: "github",
      url: () =>
        `https://api.github.com/search/issues?q=${encodeURIComponent(`is:pr is:merged author:@me merged:>=${day}`)}&sort=updated&order=desc&per_page=${PER_PAGE}`,
      headers: { ...accept, Accept: "application/vnd.github+json" },
      parse: fromGithubSearch,
    },
    {
      name: "GitLab",
      providerId: "gitlab",
      url: () =>
        `${resolveBaseUrl("gitlab", who.engagement ?? DEFAULT_ENGAGEMENT)}/merge_requests?scope=created_by_me&state=merged&updated_after=${encodeURIComponent(since.toISOString())}&order_by=updated_at&sort=desc&per_page=${PER_PAGE}`,
      headers: { ...accept, Accept: "application/json" },
      parse: fromGitlabList,
    },
  ];

  const connected: string[] = [];
  const unavailable: string[] = [];
  const lists = await Promise.all(
    sources.map(async (s) => {
      const tokens = await loadTokens({ orgId: who.orgId, userId: who.userId, providerId: s.providerId });
      if (!tokens?.accessToken) return [];
      connected.push(s.name);
      try {
        const res = await doFetch(s.url(), {
          headers: { ...s.headers, Authorization: `Bearer ${tokens.accessToken}` },
          signal: AbortSignal.timeout(TIMEOUT_MS),
          redirect: "error",
        });
        if (!res.ok) throw new Error("upstream");
        return s.parse(await res.json());
      } catch {
        unavailable.push(s.name);
        return [];
      }
    }),
  );
  const items = lists
    .flat()
    .filter((i) => Date.parse(i.mergedAt) >= since.getTime())
    .sort((a, b) => Date.parse(b.mergedAt) - Date.parse(a.mergedAt));
  return {
    items,
    repos: byUse(items.flatMap((i) => (i.repo ? [i.repo] : []))),
    labels: byUse(items.flatMap((i) => i.labels)),
    connected,
    unavailable,
  };
}
