import { mixesBranches } from "@espace-devhub/shared/goal-specs";
import { DAY_MS, fullDate } from "@/lib/date";
import { quarterOf } from "./quarter";

/**
 * How long a dev environment stays broken, read from its deploy runs.
 *
 * An outage opens at the START of the first failed deploy and closes at the
 * END of the next good one: that is when the environment works again. A
 * cancelled run says nothing about the environment, so it does neither.
 *
 * This sees outages a deploy caused or fixed. An environment that fell over
 * between deploys, and who was on call, are invisible to it.
 */

/** A runbook nobody has touched for this long is called old. */
const RUNBOOK_OLD_DAYS = 180;

const settled = (e) =>
  e && !e.cancelled && (e.status === "success" || e.status === "failure") && Number.isFinite(e.ts);

/** `{ startedAt, restoredAt, minutes, open, url }[]`, oldest first. */
export function restorations(events, now = Date.now()) {
  const runs = (Array.isArray(events) ? events : []).filter(settled).sort((a, b) => a.ts - b.ts);
  const out = [];
  let down = null;
  const close = (restoredAt) =>
    out.push({
      startedAt: down.ts,
      restoredAt,
      minutes: Math.max(0, Math.round(((restoredAt ?? now) - down.ts) / 60_000)),
      open: restoredAt == null,
      url: down.url,
    });
  for (const e of runs) {
    if (e.status === "failure") {
      if (!down) down = e;
    } else if (down) {
      close(e.ts + (e.durationMs || 0));
      down = null;
    }
  }
  if (down) close(null);
  return out;
}

/**
 * This quarter across every environment, or null when none deployed: nothing
 * was measured. `worstMinutes` and `pct` are null when nothing failed, so "no
 * failures" can't be read as an instant restore. An open outage is never
 * `within` the limit, however young it is. An outage carried over from last
 * quarter counts in the one it ended in, so it can't vanish on being fixed.
 *
 * @param envs `{ name, events }[]`, names unique
 */
export function restoreSummary(envs, { limit = 120, now = Date.now() } = {}) {
  const quarter = quarterOf(now);
  const outages = [];
  const silent = [];
  let deploys = 0;
  for (const env of Array.isArray(envs) ? envs : []) {
    const inQuarter = (env.events || []).filter((e) => settled(e) && e.ts >= quarter.startMs && e.ts < quarter.endMs);
    deploys += inQuarter.length;
    if (inQuarter.length === 0) silent.push(env.name);
    for (const o of restorations(env.events, now)) {
      if (o.open || o.restoredAt >= quarter.startMs) outages.push({ ...o, env: env.name });
    }
  }
  if (deploys === 0 && outages.length === 0) return null;
  const within = outages.filter((o) => !o.open && o.minutes <= limit).length;
  return {
    quarter,
    limit,
    deploys,
    outages: outages.length,
    list: outages.sort((a, b) => Number(b.open) - Number(a.open) || b.startedAt - a.startedAt),
    within,
    open: outages.filter((o) => o.open).length,
    worstMinutes: outages.length ? Math.max(...outages.map((o) => o.minutes)) : null,
    pct: outages.length ? Math.round((within / outages.length) * 100) : null,
    silent,
  };
}

/**
 * What stops these rows from proving a limit was kept, in words. Empty when
 * everything the quarter holds was read.
 *
 * @param rows `{ name, env, events, truncated, partial, problem }[]`
 */
export function restoreGaps(rows, now = Date.now()) {
  const { startMs } = quarterOf(now);
  return (Array.isArray(rows) ? rows : []).flatMap((r) => {
    if (r.problem) return [`${r.name} could not be read`];
    if (mixesBranches(r.env)) return [`${r.name} mixes every branch's deploys`];
    const oldest = Math.min(...(r.events || []).map((e) => e.ts));
    if (r.partial || (r.truncated && oldest > startMs)) return [`${r.name} has more deploys than could be read`];
    return [];
  });
}

/**
 * A silent environment, with its last deploy when there ever was one. Hosts
 * rename environments (Vercel drops the project from the name once a repo has
 * only one), and the old name stays on GitHub's list with nothing new under it.
 */
export function noDeploysText(lastDeployAt) {
  return `No deploys this quarter${lastDeployAt ? `, the last was ${fullDate(lastDeployAt)}` : ""}`;
}

/**
 * Environment names for the picker, most recently deployed first. `idle` marks
 * one with none of the repo's latest deployments; null deployments means they
 * could not be read, which marks nothing.
 */
export function byActivity(names, deployments) {
  const list = Array.isArray(names) ? names : [];
  if (!Array.isArray(deployments)) return list.map((name) => ({ name, idle: false }));
  const recent = [...new Set(deployments.map((d) => d?.environment))].filter((name) => list.includes(name));
  return [
    ...recent.map((name) => ({ name, idle: false })),
    ...list.filter((name) => !recent.includes(name)).map((name) => ({ name, idle: true })),
  ];
}

/** "not set" · "missing" · "current" · "old", from `{ missing?, changedAt? }`. */
export function runbookState(runbook, now = Date.now()) {
  if (!runbook) return "not set";
  if (runbook.missing || !runbook.changedAt) return "missing";
  return now - Date.parse(runbook.changedAt) > RUNBOOK_OLD_DAYS * DAY_MS ? "old" : "current";
}
