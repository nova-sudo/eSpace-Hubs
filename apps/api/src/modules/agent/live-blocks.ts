/**
 * The parts of a composed view that the app fills in. The model names the
 * part (and maybe which goals); everything in it comes from the person's own
 * goals, entries and saved weeks, or from a manager's reports. Pure: rows in,
 * blocks out, and the same facts in words for the agent.
 */

import { GOAL_STATUS, goalWeightsOff, sumWeights, weighsWholePlan } from "@espace-devhub/shared/goal-specs";
import type { GoalHealth, GoalTreeView, RawEntry, SnapshotView } from "../mcp/data.js";
import type { TargetStanding } from "../mcp/standing.js";
import type { PendingApproval, TeamHealth } from "../mcp/team-data.js";
import { attentionReasons } from "../mcp/team-views.js";
import { TIER_LABEL } from "../mcp/analysis.js";
import { latestReading, savedReadings, visiblePeriods, weekStart } from "../mcp/timeline.js";
import { isDelegated } from "../mcp/views.js";

type Row = GoalHealth["groups"][number]["goals"][number];
type Period = NonNullable<Row["periods"]>[number];
export type Tone = "good" | "info" | "waiting" | "behind";

/** A form the person opens on the spot; it saves through the usual tools. */
interface FormAction { label: string; form: { tool: "open_check_in" | "open_tracker_setup"; args: Record<string, unknown> } }
interface AskAction { label: string; ask: string }

export interface BoardGoal {
  id: string;
  title: string;
  weight: number | null;
  value: string | null;
  why: string;
  tone: Tone | null;
  /** Its latest periods, oldest first. */
  periods: Array<{ label: string; state: "logged" | "missed" | "open" }>;
  action: FormAction | AskAction | null;
}
export interface GoalBoard {
  type: "goal_board";
  columns: Array<{ key: Need; title: string; line: string; goals: BoardGoal[] }>;
}
type CellState = "good" | "part" | "missed" | "open" | "read" | "none" | "ahead";
export interface GoalYear {
  type: "goal_year";
  year: number;
  columns: string[];
  now: number;
  rows: Array<{
    id: string;
    title: string;
    cells: Array<{ state: CellState; text: string; lines: string[]; log?: { period: string; date: string } }>;
  }>;
}
export interface GoalWeights {
  type: "goal_weights";
  objectives: Array<{ id: string; title: string; goals: Array<{ id: string; title: string; share: number; label: string; tone: Tone | null }> }>;
  total: number;
  problem: string | null;
}
export interface TeamGrid {
  type: "team_grid";
  people: Array<{
    id: string; name: string; role: string;
    goals: Array<{ id: string; title: string; share: number; tier: string | null; label: string }>;
    waiting: string[];
  }>;
}
export type LiveBlock = GoalBoard | GoalYear | GoalWeights | TeamGrid;
export interface Filled<B = LiveBlock> { block: B; words: string }

/** Everything the goal blocks are made of, read once for a whole view. */
export interface GoalFacts {
  tree: GoalTreeView;
  health: GoalHealth;
  standings: ReadonlyMap<string, TargetStanding>;
  snapshots: SnapshotView[];
  now: Date;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** Goals a grid can hold and still be read. */
const MAX_ROWS = 14;
const MAX_CHIPS = 8;
const TONES: Record<string, Tone> = { mint: "good", sky: "info", lav: "info", lemon: "waiting", peach: "behind" };
const NO_GOALS = "The user has no goals yet, so there is nothing to draw.";

const day = (iso: string) => `${Number(iso.slice(8))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;

const goalsOf = ({ tree }: GoalFacts) => [...tree.l1s, ...tree.assigned].flatMap((l1) => l1.l2s ?? []);

/** Every goal's row, or only the ones asked for, in the order of the tree. */
function rowsOf(f: GoalFacts, ids?: string[]): Row[] | string {
  const rows = f.health.groups.flatMap((g) => g.goals);
  if (rows.length === 0) return NO_GOALS;
  if (!ids?.length) return rows;
  const unknown = ids.find((id) => !rows.some((r) => r.id === id));
  return unknown ? `The user has no goal with the id "${unknown}". Look it up with list_goals.` : rows.filter((r) => ids.includes(r.id));
}

const standingTone = (s: TargetStanding | undefined): Tone | null => (s ? (TONES[s.tone] ?? null) : null);

// ─── what each goal needs ────────────────────────────────────────────

export type Need = "log" | "setup" | "improve" | "leave";
const COLUMNS: Array<{ key: Need; title: string; line: string }> = [
  { key: "log", title: "Log it", line: "Waiting for an entry from you" },
  { key: "setup", title: "Set it up", line: "Can't be measured yet" },
  { key: "improve", title: "Improve it", line: "Measured, and short of its target" },
  { key: "leave", title: "Leave it", line: "Nothing to do now" },
];

const CHIP: Partial<Record<Period["state"], BoardGoal["periods"][number]["state"]>> = {
  filled: "logged", settled: "logged", owed: "missed", current: "open",
};

function placed(r: Row, standing: TargetStanding | undefined, shared: boolean): { need: Need; why: string; tone: Tone | null; action: BoardGoal["action"] } {
  const set = (why: string, action: BoardGoal["action"]) => ({ need: "setup" as const, why, tone: "waiting" as const, action });
  const leave = (why: string, tone: Tone | null) => ({ need: "leave" as const, why, tone, action: null });
  if (isDelegated(r)) return leave("Someone else judges it", null);
  if (r.readiness === "pending-approval") return leave("Its tracker waits for approval", "waiting");
  if (r.status === GOAL_STATUS.UNCLASSIFIED) {
    return set("No tracker yet", shared ? null : { label: "Set up", form: { tool: "open_tracker_setup", args: { goal_id: r.id } } });
  }
  const missing = r.needs?.[0];
  if (missing || r.status === GOAL_STATUS.NEEDS_SETUP) {
    return set(missing ?? r.statusReason ?? "Its setup isn't finished", { label: "Finish setup", ask: `Help me finish setting up "${r.title}"` });
  }
  const log = (why: string, tone: Tone) => ({
    need: "log" as const, why, tone, action: { label: "Log it", form: { tool: "open_check_in" as const, args: { goal_id: r.id } } },
  });
  const owed = r.logged?.owed ?? 0;
  if (r.variant !== "auto") {
    if (owed > 0) return log(r.statusReason ?? `${owed} missed`, "behind");
    if (r.status === GOAL_STATUS.NOT_LOGGED) return log("Nothing logged yet", "waiting");
    const open = r.periods?.find((p) => p.state === "current");
    if (open) return log(`${open.label} is open until ${day(open.end)}`, "waiting");
  }
  const tone = standingTone(standing);
  if (tone === "behind") return { need: "improve", why: standing!.text, tone, action: { label: "What would help?", ask: `What would move "${r.title}" up?` } };
  if (r.status === GOAL_STATUS.BEHIND) {
    return { need: "improve", why: r.statusReason ?? "Behind", tone: "behind", action: { label: "What would help?", ask: `What would move "${r.title}" up?` } };
  }
  return leave(standing?.text ?? r.statusReason ?? (r.variant === "auto" ? "Measured for you" : r.statusLabel), tone);
}

function valueOf(r: Row, f: GoalFacts): string | null {
  const s = f.standings.get(r.id);
  if (s) return `${s.have}${s.unit === "%" ? "%" : ""}${s.span && s.op.startsWith(">") ? ` of ${s.need}` : ""}`;
  if (r.source) return latestReading(r.id, r.source, f.snapshots, { reading: r.reading, asOf: r.readingAsOf })?.text ?? null;
  return r.logged && r.logged.due > 0 ? `${r.logged.done} of ${r.logged.due}` : null;
}

export function goalBoard(f: GoalFacts, ids?: string[]): Filled<GoalBoard> | string {
  const rows = rowsOf(f, ids);
  if (typeof rows === "string") return rows;
  const goals = new Map(goalsOf(f).map((g) => [g.id, g]));
  const shared = new Set(f.tree.assigned.flatMap((l1) => l1.l2s ?? []).map((g) => g.id));
  const all = rows.map((r) => {
    const { need, why, tone, action } = placed(r, f.standings.get(r.id), shared.has(r.id));
    const goal: BoardGoal = {
      id: r.id, title: r.title, weight: Number(goals.get(r.id)?.weightage) || null, value: valueOf(r, f), why, tone, action,
      periods: (r.periods ?? []).flatMap((p) => (CHIP[p.state] ? [{ label: p.label, state: CHIP[p.state]! }] : [])).slice(-MAX_CHIPS),
    };
    return { need, goal };
  });
  const block: GoalBoard = {
    type: "goal_board",
    columns: COLUMNS.map((c) => ({
      ...c,
      goals: all.filter((g) => g.need === c.key).map((g) => g.goal).sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0)),
    })),
  };
  const words = block.columns
    .filter((c) => c.goals.length > 0)
    .map((c) => `${c.title}: ${c.goals.map((g) => `${g.title} (${[g.value, g.why].filter(Boolean).join("; ")})`).join(", ")}.`);
  return { block, words: words.join("\n") };
}

// ─── the year ────────────────────────────────────────────────────────

const STATE_WORDS: Record<Period["state"], string> = {
  filled: "logged", settled: "nothing to report", owed: "missed", current: "open", future: "still to come", before: "before it was tracked",
};

function periodCell(periods: Period[], today: string) {
  const due = periods.filter((p) => p.state === "filled" || p.state === "settled" || p.state === "owed");
  const done = due.filter((p) => p.state !== "owed").length;
  const lines = periods.filter((p) => p.state !== "before").map((p) => `${p.label}: ${STATE_WORDS[p.state]}`);
  const open = periods.find((p) => p.state === "owed") ?? periods.find((p) => p.state === "current");
  const state: CellState =
    due.length === 0
      ? periods.some((p) => p.state === "current") ? "open" : periods.some((p) => p.state === "future") ? "ahead" : "none"
      : done === due.length ? "good" : done === 0 ? "missed" : "part";
  return { state, text: due.length > 1 ? `${done}/${due.length}` : "", lines, ...(open ? { log: { period: open.key, date: open.end < today ? open.end : today } } : {}) };
}

/**
 * Goals by the months of this year. `entries` holds the ones of goals that are
 * logged by hand without periods of their own.
 */
export function goalYear(f: GoalFacts, entries: ReadonlyMap<string, RawEntry[]>, ids?: string[]): Filled<GoalYear> | string {
  const rows = rowsOf(f, ids);
  if (typeof rows === "string") return rows;
  const year = f.now.getUTCFullYear();
  const now = f.now.getUTCMonth();
  const due = new Map(goalsOf(f).map((g) => [g.id, g.dueDate ?? ""]));
  const inMonth = (ms: number, m: number) => new Date(ms).getUTCFullYear() === year && new Date(ms).getUTCMonth() === m;
  const drawn = rows.slice(0, MAX_ROWS).map((r) => {
    const saved = savedReadings(r.id, r.source ?? null, f.snapshots);
    const periods = r.periods && visiblePeriods(r.periods, due.get(r.id) ?? "");
    const standing = f.standings.get(r.id);
    const cells = MONTHS.map((_, m): GoalYear["rows"][number]["cells"][number] => {
      if (saved) {
        // The week belongs to the month its middle is in.
        const weeks = saved.weeks.filter((w) => inMonth((weekStart(w.week) ?? 0) + 3 * 86_400_000, m));
        const last = weeks.at(-1);
        if (!last) return { state: m > now ? "ahead" : "none", text: "", lines: [] };
        const meets = standing && standing.span === null ? (standing.op.startsWith("<") ? last.value <= standing.need : last.value >= standing.need) : null;
        return { state: meets === null ? "read" : meets ? "good" : "missed", text: String(last.value), lines: weeks.map((w) => `${w.week.split("-")[0]}: ${w.text}`) };
      }
      if (periods) return periodCell(periods.filter((p) => inMonth(Date.parse(p.end), m)), f.now.toISOString().slice(0, 10));
      const n = (entries.get(r.id) ?? []).filter((e) => inMonth(e.ts, m)).length;
      return n > 0
        ? { state: "good", text: String(n), lines: [`${n} ${n === 1 ? "entry" : "entries"}`] }
        : { state: m > now ? "ahead" : "none", text: "", lines: [] };
    });
    return { id: r.id, title: r.title, cells };
  });
  const words = drawn.map((r) => {
    const said = r.cells.flatMap((c, m) => (c.lines.length && c.state !== "ahead" ? [`${MONTHS[m]} ${c.lines.length > 3 ? `${c.text || c.state}` : c.lines.join(", ")}`] : []));
    return `${r.title}: ${said.join("; ") || "nothing this year"}.`;
  });
  if (rows.length > drawn.length) words.push(`${rows.length - drawn.length} more goals are not in it: name goal_ids to pick.`);
  return { block: { type: "goal_year", year, columns: MONTHS, now, rows: drawn }, words: words.join("\n") };
}

// ─── weights ─────────────────────────────────────────────────────────

/** Each goal's share of the whole plan, whichever way the weights are written. */
function shares(l1s: ReadonlyArray<{ weightage?: number; goals: ReadonlyArray<{ weightage?: number }> }>): number[][] {
  const whole = weighsWholePlan(l1s.map((l1) => ({ l2s: l1.goals })));
  return l1s.map((l1) => l1.goals.map((g) => {
    const own = Number(g.weightage) || 0;
    return Math.round((whole ? own : (own * (Number(l1.weightage) || 0)) / 100) * 10) / 10;
  }));
}

export function goalWeights(f: GoalFacts): Filled<GoalWeights> | string {
  const l1s = f.tree.l1s;
  const rows = new Map(f.health.groups.flatMap((g) => g.goals).map((r) => [r.id, r]));
  if (l1s.every((l1) => (l1.l2s ?? []).length === 0)) return NO_GOALS;
  const share = shares(l1s.map((l1) => ({ weightage: l1.weightage, goals: l1.l2s ?? [] })));
  const objectives = l1s.map((l1, i) => ({
    id: l1.id,
    title: l1.title,
    goals: (l1.l2s ?? []).map((g, j) => {
      const r = rows.get(g.id);
      const standing = f.standings.get(g.id);
      // Without its setup nothing says how it does.
      const missing = !standing && (r?.needs?.length ?? 0) > 0;
      return {
        id: g.id, title: g.title, share: share[i]![j]!,
        label: missing ? "Setup unfinished" : (standing?.label ?? r?.statusLabel ?? "No tracker yet"),
        tone: missing ? "waiting" : standingTone(standing) ?? (r ? (TONES[r.statusTone] ?? null) : null),
      };
    }),
  }));
  const total = Math.round(share.flat().reduce((a, b) => a + b, 0) * 10) / 10;
  if (total === 0) return "None of the user's goals has a weight yet.";
  const objectiveSum = sumWeights(l1s);
  const off = l1s.map((l1) => ({ title: l1.title, sum: goalWeightsOff(l1, l1s) })).find((o) => o.sum !== null);
  const problem = off
    ? `The goals of "${off.title}" add up to ${off.sum}, not 100.`
    : !weighsWholePlan(l1s) && objectiveSum !== 100 ? `The objectives add up to ${objectiveSum}, not 100.` : null;
  const words = objectives.flatMap((o) => o.goals.map((g) => `${g.title}: ${g.share}% (${g.label})`)).join(", ");
  return { block: { type: "goal_weights", objectives, total, problem }, words: `Share of the whole plan. ${words}.${problem ? ` ${problem}` : ""}` };
}

// ─── a manager's people ──────────────────────────────────────────────

export function teamGrid(team: TeamHealth[], approvals: PendingApproval[]): Filled<TeamGrid> | string {
  if (team.length === 0) return "The user has no direct reports.";
  const people = team.map((h) => {
    const share = shares(h.groups.map((g) => ({ weightage: g.l1.weightage, goals: g.goals })));
    return {
      id: h.user.id,
      name: h.user.displayName,
      role: [h.user.level, h.user.department].filter(Boolean).join(", "),
      goals: h.groups.flatMap((g, i) => g.goals.map((r, j) => ({
        id: r.id, title: r.title, share: share[i]![j]!,
        tier: r.tier?.tier ?? null, label: r.tier ? TIER_LABEL[r.tier.tier as keyof typeof TIER_LABEL] : "Not graded",
      }))),
      waiting: attentionReasons(h, approvals.filter((a) => a.user.id === h.user.id).length),
    };
  }).sort((a, b) => b.waiting.length - a.waiting.length || a.name.localeCompare(b.name));
  const words = people.map((p) => {
    const tiers = new Map<string, number>();
    for (const g of p.goals) tiers.set(g.label, (tiers.get(g.label) ?? 0) + 1);
    return `${p.name}: ${[...tiers].map(([t, n]) => `${n} ${t.toLowerCase()}`).join(", ") || "no goals"}. Waiting on the manager: ${p.waiting.join(", ") || "nothing"}.`;
  });
  return { block: { type: "team_grid", people }, words: words.join("\n") };
}
