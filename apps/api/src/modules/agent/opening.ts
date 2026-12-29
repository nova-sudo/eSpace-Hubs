/**
 * What Home opens with, before anything is asked: only what changed in the
 * last week and needs the person. Worked out without a model, so it costs
 * nothing and says nothing that isn't in their data. Pure.
 */

import type { GuidedView, SnapshotView } from "../mcp/data.js";
import { isLimit } from "../mcp/standing.js";
import type { PendingApproval, TeamHealth } from "../mcp/team-data.js";
import { attentionReasons } from "../mcp/team-views.js";
import { savedReadings, weekStart } from "../mcp/timeline.js";
import type { ViewBlock } from "./app-tools.js";
import type { GoalFacts } from "./live-blocks.js";

const DAY = 86_400_000;
const WEEK = 7 * DAY;
const MAX_ITEMS = 6;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export interface OpeningView { title: string; lead: string; blocks: ViewBlock[] }

type Item = Extract<ViewBlock, { type: "list" }>["items"][number];
const day = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const cut = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

/** A measured goal that met its target the week before and doesn't now. */
function slipped(f: GoalFacts, snapshots: readonly SnapshotView[]): Array<{ id: string; item: Item }> {
  return f.health.groups.flatMap((g) => g.goals).flatMap((r) => {
    const s = f.standings.get(r.id);
    const weeks = savedReadings(r.id, r.source ?? null, snapshots)?.weeks ?? [];
    const [before, last] = weeks.slice(-2);
    // A total that grows starts low each time; only a rate can slip.
    if (!s || s.span !== null || !before || !last) return [];
    const at = weekStart(last.week) ?? 0;
    if (f.now.getTime() - at > 2 * WEEK) return [];
    const meets = (v: number) => (isLimit(s.op) ? v <= s.need : v >= s.need);
    if (!meets(before.value) || meets(last.value)) return [];
    return [{
      id: r.id,
      item: { title: cut(r.title, 200), detail: `${before.text} in ${before.week.split("-")[0]}, ${last.text} in ${last.week.split("-")[0]}. ${isLimit(s.op) ? "Limit" : "Target"} ${s.need}${s.unit === "%" ? "%" : ""}.`, tone: "behind" as const, ask: cut(`Why did "${r.title}" slip?`, 300) },
    }];
  });
}

export function goalOpening(f: GoalFacts, plan: GuidedView["plan"] | null | undefined): OpeningView | null {
  const today = f.now.toISOString().slice(0, 10);
  const since = new Date(f.now.getTime() - WEEK).toISOString().slice(0, 10);
  const slips = slipped(f, f.snapshots);
  const missed = f.health.groups.flatMap((g) => g.goals).flatMap((r) => {
    const late = (r.periods ?? []).filter((p) => p.state === "owed" && p.end < today && p.end >= since);
    return late.length === 0 ? [] : [{
      id: r.id,
      item: { title: cut(r.title, 200), detail: `Nothing logged for ${late.map((p) => p.label).join(", ")}. It closed on ${day(late.at(-1)!.end)}.`, tone: "waiting" as const, ask: cut(`Log ${late[0]!.label} for "${r.title}"`, 300) },
    }];
  });
  const late = plan?.status !== "active" ? [] : plan.goals.flatMap((g) => g.actions
    .filter((a) => !a.doneAt && a.due && a.due < today && a.due >= since)
    .map((a) => ({ id: g.goalId, item: { title: cut(a.title, 200), detail: `In your plan, due ${day(a.due!)}.`, tone: "behind" as const, ask: cut(`Help me with "${a.title}" from my plan`, 300) } })));
  const all = [...slips, ...missed, ...late];
  if (all.length === 0) return null;
  const said = [
    slips.length ? `${count(slips.length, "goal")} slipped` : null,
    missed.length ? `${count(missed.length, "check-in")} missed` : null,
    late.length ? `${count(late.length, "plan action")} ran late` : null,
  ].filter((x): x is string => x !== null);
  const known = new Set(f.health.groups.flatMap((g) => g.goals).map((g) => g.id));
  const ids = [...new Set([...slips, ...missed].map((x) => x.id))].filter((id) => known.has(id)).slice(0, 4);
  return {
    title: `${said.slice(0, 2).join(" and ")} this week`,
    lead: "What changed in the last seven days. Everything else is as you left it.",
    blocks: [
      { type: "list", ...(ids.length ? { width: "half" as const } : {}), items: all.slice(0, MAX_ITEMS).map((x) => x.item) },
      ...(ids.length ? [{ type: "goal_year" as const, width: "half" as const, goal_ids: ids }] : []),
    ],
  };
}

export function teamOpening(team: TeamHealth[], approvals: PendingApproval[]): OpeningView | null {
  const waiting = team.flatMap((h) => {
    const reasons = attentionReasons(h, approvals.filter((a) => a.user.id === h.user.id).length);
    return reasons.length ? [{ title: cut(h.user.displayName, 200), detail: cut(reasons.join(", "), 400), tone: "waiting" as const, ask: cut(`What is waiting on me from ${h.user.displayName}?`, 300) }] : [];
  });
  if (waiting.length === 0) return null;
  return {
    title: `${count(waiting.length, "person").replace("persons", "people")} ${waiting.length === 1 ? "is" : "are"} waiting on you`,
    lead: "Grades, approvals and packets that need your decision.",
    blocks: [{ type: "list", items: waiting.slice(0, 12) }],
  };
}
