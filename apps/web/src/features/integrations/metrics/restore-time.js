import { DAY_MS } from "../hooks/provider-windows";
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
 * `within` the limit, however young it is.
 *
 * @param envs `{ name, events }[]`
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
      if (o.open || o.startedAt >= quarter.startMs) outages.push({ ...o, env: env.name });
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

/** "not set" · "missing" · "current" · "old", from `{ missing?, changedAt? }`. */
export function runbookState(runbook, now = Date.now()) {
  if (!runbook) return "not set";
  if (runbook.missing || !runbook.changedAt) return "missing";
  return now - Date.parse(runbook.changedAt) > RUNBOOK_OLD_DAYS * DAY_MS ? "old" : "current";
}
