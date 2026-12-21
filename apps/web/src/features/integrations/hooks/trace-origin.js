import { githubApi, gitlabApi } from "../api-clients";
import { mrKey, pickOrigin, repairedPaths, revertedNumber } from "../metrics/escaped-defects";
import { mrRepo } from "../metrics/repo-filter";

/** The three lookups a trace needs, with the provider's own repo handle bound. */
export function originLookups(mr) {
  if (mr.source === "gitlab") {
    return {
      changes: () => gitlabApi.mrChanges(mr.project_id, mr.number),
      lastCommit: (sha, path) => gitlabApi.lastCommitForPath(mr.project_id, sha, path),
      pulls: (sha) => gitlabApi.mrsForCommit(mr.project_id, sha),
    };
  }
  const repo = mrRepo(mr);
  return {
    changes: () => githubApi.pullChanges(repo, mr.number),
    lastCommit: (sha, path) => githubApi.lastCommitForPath(repo, sha, path),
    pulls: (sha) => githubApi.pullsForCommit(repo, sha),
  };
}

/** Gone or unreadable: no answer will ever come, so "no origin" is final. */
const isFinal = (err) => !err?.rateLimited && (err?.status === 404 || err?.status === 422);

/**
 * The pull request a fix repairs, or null when its files lead to none.
 *
 * History is read from the fix's BASE commit, so the fix's own commits can
 * never be mistaken for the change it repairs, however it was merged.
 *
 * Throws on any failure that might succeed later (rate limit, network): a
 * defect that could not be looked up must not read as one that has no origin.
 */
export async function traceOrigin(mr, lookups = originLookups(mr)) {
  const reverted = revertedNumber(mr);
  if (reverted != null) {
    return { key: mrKey({ ...mr, number: reverted }), number: reverted, title: null, mergedAt: null };
  }
  try {
    const { baseSha, files } = await lookups.changes();
    const paths = repairedPaths(files);
    if (!baseSha || paths.length === 0) return null;
    const commits = await Promise.all(paths.map((p) => lookups.lastCommit(baseSha, p)));
    const found = new Map();
    await Promise.all(
      [...new Set(commits.filter(Boolean))].map(async (sha) => {
        // A commit can sit in its own PR and in every release PR that carried
        // it onwards. The one merged first is where it was written.
        const [pull] = [...(await lookups.pulls(sha))].sort((a, b) => new Date(a.mergedAt) - new Date(b.mergedAt));
        if (pull) found.set(sha, { ...pull, key: mrKey({ ...mr, number: pull.number }) });
      }),
    );
    return pickOrigin(commits.map((sha) => found.get(sha)));
  } catch (err) {
    if (isFinal(err)) return null;
    throw err;
  }
}
