import { defectKey } from "@espace-devhub/shared/goal-specs";
import { mergedInQuarter, quarterOf } from "./quarter";
import { mrRepo } from "./repo-filter";

/**
 * Escaped defects: how much of what someone shipped had to be repaired later.
 *
 * Counting the bug-fix pull requests a person MERGED (what TICKET_TYPE_SHARE
 * and LABEL_SHARE do) charges the defect to whoever fixed it. This charges it
 * to the pull request that last changed the files the fix repairs, whoever
 * wrote the fix.
 *
 * What it can't see is reported, never guessed: a defect nobody marked, a fix
 * whose files lead to no pull request (`unmatched`), a severity nobody
 * labelled, and whether a preventive action was closed.
 */

const DEFECT_LABEL = /^(?:[\w-]+\s*(?:::?|\/)\s*)?(?:bug|hotfix)$/i;
const MAJOR_LABEL = /^(?:[\w-]+\s*(?:::?|\/)\s*)?(?:critical|blocker|major|p0|p1|sev-?[01])$/i;

/** Files that change with almost every PR, or whose change isn't the defect. */
const NOISE_PATH =
  /(?:^|\/)(?:package-lock\.json|yarn\.lock|pnpm-lock\.yaml|composer\.lock|gemfile\.lock|podfile\.lock|changelog[^/]*)$|\.(?:md|snap|lock)$|\.(?:test|spec)\.[^/]+$|(?:^|\/)(?:__tests__|tests?)\//i;

/** Files looked up per fix. The first few identify the origin; more is cost. */
export const MAX_REPAIRED_PATHS = 5;

function labelsOf(mr) {
  return (Array.isArray(mr?.labels) ? mr.labels : []).filter((l) => typeof l === "string");
}

/** One identity for a pull request across the author's list and lookups. */
export function mrKey(mr) {
  const repo = mrRepo(mr);
  const number = mr?.number ?? mr?.iid;
  return repo && number != null ? `${mr.source || "github"}:${repo}#${number}` : null;
}

/**
 * Why a merged PR counts as repairing a defect, or null when it doesn't.
 * A conventional "fix:" title is not enough: much of that is polish on work
 * that never shipped broken.
 */
export function classifyFix(mr) {
  const title = (mr?.title || "").trim();
  if (/^revert "/i.test(title)) {
    const depth = title.match(/revert "/gi).length;
    return depth % 2 === 1 ? "revert" : null;
  }
  if (labelsOf(mr).some((l) => DEFECT_LABEL.test(l.trim()))) return "label";
  if (/^\[?hotfix\b/i.test(title) || /^hotfix\b/i.test(mr?.source_branch || "")) return "hotfix";
  if (Object.values(mr?.jira_issue_types || {}).includes("bug")) return "ticket";
  return null;
}

/**
 * Why the defects found may be fewer than there are, in words; empty when every
 * fix that could be seen was followed up.
 */
export function defectGaps({ fixesBeyondCap = 0, reposBeyondCap = 0, listCapped = false, ticketsUnread = 0, jiraConnected = true } = {}) {
  return [
    fixesBeyondCap > 0 ? `older fixes not traced: ${fixesBeyondCap}` : null,
    reposBeyondCap > 0 ? `repos not searched: ${reposBeyondCap}` : null,
    listCapped ? "more merged PRs than could be read" : null,
    ticketsUnread > 0
      ? jiraConnected
        ? `tickets not looked up: ${ticketsUnread}`
        : `Jira is not connected, so ${ticketsUnread} PRs that name a ticket can't be checked`
      : null,
  ].filter(Boolean);
}

/** A conventional "fix:" title. Reported when it is all a PR has. */
export function isPlainFix(mr) {
  return /^(?:bug)?fix(?:\([^)]*\))?!?:/i.test((mr?.title || "").trim());
}

/** The pull request number a revert names, when it is in the same repo. */
export function revertedNumber(mr) {
  const m = /\breverts\s+(?:merge request\s+)?([\w.-]+(?:\/[\w.-]+)+)?[#!](\d+)/i.exec(mr?.description || "");
  if (!m) return null;
  if (m[1] && m[1].toLowerCase() !== mrRepo(mr)) return null;
  return Number(m[2]);
}

/** The files worth tracing back, from `{ path, added }[]`. */
export function repairedPaths(files) {
  return (Array.isArray(files) ? files : [])
    .filter((f) => f?.path && !f.added && !NOISE_PATH.test(f.path))
    .map((f) => f.path)
    .slice(0, MAX_REPAIRED_PATHS);
}

/** The PR behind most of the repaired files; the newest one on a tie. */
export function pickOrigin(origins) {
  const votes = new Map();
  for (const o of Array.isArray(origins) ? origins : []) {
    if (!o?.key) continue;
    const seen = votes.get(o.key) || { origin: o, n: 0 };
    seen.n += 1;
    votes.set(o.key, seen);
  }
  const ranked = [...votes.values()].sort(
    (a, b) => b.n - a.n || new Date(b.origin.mergedAt || 0) - new Date(a.origin.mergedAt || 0),
  );
  return ranked[0]?.origin ?? null;
}

const EMPTY_ANSWER = /^(?:n\/?a|tbd|todo|none|unknown|-+|\.+)\.?$/i;

/** The text of a "root cause" section or line, or null when unfilled. */
export function rootCauseFrom(text) {
  if (typeof text !== "string") return null;
  const lines = text.replace(/<!--[\s\S]*?-->/g, "").split(/\r?\n/);
  const at = lines.findIndex((l) => /^[\s#*_>-]*root cause\b/i.test(l));
  if (at < 0) return null;
  const clean = (l) => l.replace(/^[\s*_>:-]+|[\s*_]+$/g, "");
  const inline = clean(lines[at].replace(/^[\s#*_>-]*root cause(?:\s+analysis)?/i, ""));
  const out = inline ? [inline] : [];
  if (!inline) {
    for (const line of lines.slice(at + 1)) {
      if (/^\s*#/.test(line) || (out.length > 0 && !line.trim())) break;
      if (clean(line)) out.push(clean(line));
    }
  }
  const answer = out.join(" ").trim();
  return answer && !EMPTY_ANSWER.test(answer) ? answer.slice(0, 280) : null;
}

/** Major or critical, from the fix's labels. No label means not known. */
export function isMajorFix(mr) {
  return labelsOf(mr).some((l) => MAJOR_LABEL.test(l.trim()));
}

/**
 * Ids of the fixes a person disputes, from their goal inputs; the latest entry
 * for a fix wins. These date from before a dispute went to the manager: they
 * mark a defect and never remove it from the rate. Only a confirmed claim does.
 */
export function disputedFixes(entries) {
  const out = new Set();
  for (const e of Array.isArray(entries) ? entries : []) {
    const id = e?.value?.disputedFix;
    if (typeof id !== "string") continue;
    if (e.value.disputed === true) out.add(id);
    else out.delete(id);
  }
  return out;
}

/** What says two fixes repair the same bug: its Bug ticket, or a telling title. */
function bugIds(mr) {
  const tickets = Object.entries(mr?.jira_issue_types || {}).filter(([, type]) => type === "bug").map(([key]) => key);
  const title = (mr?.title || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  // "Hotfix" twice is two bugs until something says otherwise.
  return title.split(" ").length >= 3 ? [...tickets, title] : tickets;
}

/**
 * One defect per bug. A hotfix and its back-merge, or two PRs for one ticket,
 * repair the same thing: same origin, and the same Bug ticket or title. A
 * shared story ticket is not enough, one story can ship several bugs. `fixes`
 * keeps every PR that repaired it.
 */
function oncePerBug(defects) {
  const seen = new Map();
  const out = [];
  for (const d of defects) {
    const ids = bugIds(d.mr).map((id) => `${d.origin.key} ${id}`);
    let bug = ids.map((id) => seen.get(id)).find(Boolean);
    if (bug) bug.fixes.push(d.mr);
    else out.push((bug = { ...d, fixes: [d.mr] }));
    ids.forEach((id) => seen.set(id, bug));
  }
  return out;
}

/**
 * This quarter's reading.
 *
 * @param mrs     the person's own merged PRs, reaching back far enough to
 *                recognise older work a fix repairs
 * @param fixes   `{ mr, reason, origin, rootCause }[]`, any author
 *
 * @param cleared addresses (`defectKey`) of the fixes a manager agreed weren't
 *                for this person's defects. A bug is cleared with all its fixes.
 *
 * `rate` is null with nothing delivered: there is no rate to speak of.
 */
export function escapedDefects({ mrs, fixes, cleared = new Set(), now = Date.now() }) {
  const quarter = quarterOf(now);
  const deliverables = mergedInQuarter(mrs, quarter).length;
  const mine = new Set((Array.isArray(mrs) ? mrs : []).map(mrKey).filter(Boolean));
  const inQuarter = (Array.isArray(fixes) ? fixes : []).filter(
    (f) => mergedInQuarter([f.mr], quarter).length > 0,
  );
  const all = oncePerBug(
    inQuarter
      .filter((f) => f.origin && mine.has(f.origin.key))
      .map((f) => ({ ...f, major: isMajorFix(f.mr) }))
      .sort((a, b) => new Date(b.mr.merged_at) - new Date(a.mr.merged_at)),
  );
  const isCleared = (d) => d.fixes.some((mr) => cleared.has(defectKey(mr.web_url)));
  const defects = all.filter((d) => !isCleared(d));
  return {
    quarter,
    deliverables,
    defects,
    cleared: all.length - defects.length,
    rate: deliverables > 0 ? Math.round((defects.length / deliverables) * 1000) / 10 : null,
    major: defects.filter((d) => d.major).length,
    withRootCause: defects.filter((d) => d.rootCause).length,
    unmatched: inQuarter.filter((f) => !f.origin).length,
  };
}
