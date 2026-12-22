/**
 * The guided processes: which steps each has, and where the user stands.
 * A step is done when the user's real data says so, so progress survives
 * any chat and matches what they did on the website. Pure; unit-tested in
 * mcp-processes.test.ts.
 */

import { GOAL_STATUS } from "@espace-devhub/shared/goal-specs";
import type { CompletionPlanGoal, GoalL2, GoalTier } from "../../db/types.js";
import { projectSpec } from "../manager/goal-detail.js";
import { checkGoalPlan, gapToNextTier, TIER_ORDER } from "./analysis.js";
import type { EvidenceView, GoalDetail, GoalHealth, GoalTreeView, GuidedView, IntegrationView } from "./data.js";
import {
  PROCESS_IDS,
  STEP_IDS,
  TOOL_IDS,
  type PlanCandidate,
  type ProcessDetail,
  type ProcessId,
  type ProcessStep,
  type ProcessSummary,
  type StepId,
  type ToolId,
  type ToolStatus,
} from "./process-model.js";

type Spec = Record<string, unknown>;

export interface ProcessFacts {
  now: Date;
  tree: GoalTreeView;
  health: GoalHealth;
  /** Tracker per goal id, for every goal that has one. */
  specs: ReadonlyMap<string, Spec>;
  /** Goals whose tracker still has required questions open. */
  questions: readonly string[];
  evidence: readonly EvidenceView[];
  integrations: readonly IntegrationView[];
  guided: GuidedView;
  /** Tools this user's hubs work with. */
  toolIds: readonly ToolId[];
  settingsUrl: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** A skipped step is asked again after this long. */
const SKIP_DAYS = 30;
/** Evidence older than this belongs to an earlier review. */
const EVIDENCE_DAYS = 365;
/** A goal logged this recently isn't asked for again, even if it is still behind. */
const LOGGED_DAYS = 7;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const listed = (names: string[]) =>
  names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

const TEXT: Record<ProcessId, { title: string; about: string }> = {
  connect: { title: "Connect your tools", about: "So your work is counted for you" },
  goals: { title: "Add your goals and analyze them", about: "From your document to a tracker on every goal" },
  evidence: { title: "Prepare your evidence", about: "Your best work, matched to your goals" },
  plan: { title: "Goal Completion Plan", about: "What to do, and by when, to reach the tier you want" },
};

const STEP_TEXT: Record<StepId, { title: string; how: string }> = {
  choose: { title: "Choose your tools", how: "Ask which tools they work with and save them with update_process (tools)." },
  sign_in: { title: "Sign in to each one", how: "Give them connect.settingsUrl. They sign in on the website: never ask for a password, token or key in the chat." },
  check: { title: "Test the connections", how: "Call check_integrations and say which work." },
  add: { title: "Add your goals", how: "Offer three ways: read them from Zoho People in the browser where they are signed in (ask for browser access, only read, never ask for the password), read their goals document, or add goals one by one with open_goal_form. Load what you read with import_goals once they agree." },
  review: { title: "Check weights and dates", how: "Call check_goal_plan and fix each problem with update_goal once they agree. Leave missing trackers for the next step." },
  trackers: { title: "Set up a tracker for each goal", how: "Call open_tracker_setup, or preview_tracker then save_tracker for each goal that has none. For a personal development plan goal, ask them to attach the plan document first: its tracker is built from it." },
  questions: { title: "Answer the trackers' questions", how: "Call open_check_in for each goal in goals.questions, or ask and save with answer_goal_context." },
  log: { title: "Log what you owe", how: "Call open_check_in." },
  pick: { title: "Pick your best work", how: "Call open_evidence_picker and save their picks with star_evidence. Tickets and reviews go through log_evidence." },
  match: { title: "Match it to your goals", how: "Suggest a goal for each evidence.items entry without goalIds, and save with link_evidence once they agree." },
  impact: { title: "Say what it achieved", how: "Draft a one-line impact for each entry with an empty impact, and save with link_evidence once they agree." },
  targets: { title: "Choose where each goal should end", how: "Ask which tier they want for each plan.candidates goal, then call draft_completion_plan." },
  actions: { title: "Review the actions", how: "Show plan.goals, adjust with them, then call save_completion_plan." },
  work: { title: "Work through it", how: "Show the open actions by date. When they finish one, call tick_plan_action." },
};

export const TOOL_TEXT: Record<ToolId, { label: string; gives: string }> = {
  github: { label: "GitHub", gives: "Merged pull requests, reviews and deploys" },
  gitlab: { label: "GitLab", gives: "Merge requests and review rounds" },
  jira: { label: "Jira", gives: "Ticket cycle time and bug fixes" },
  jenkins: { label: "Jenkins", gives: "Builds and deploys" },
};

// ─── connect ─────────────────────────────────────────────────────────

/** What the last call to a provider says about its connection. */
function connectionState(label: string, row: IntegrationView): Pick<ToolStatus, "works" | "problem"> {
  const error = row.lastError;
  if (error) {
    if (/ 40[13]$/.test(error)) {
      return { works: false, problem: `${label} didn't accept your sign-in. Connect it again on the website.` };
    }
    if (/^(Network|Timeout)|\b5\d\d$/.test(error)) {
      return { works: false, problem: `${label} couldn't be reached. Try again in a moment.` };
    }
    // Any other answer (a missing project, say) still means the sign-in works.
    return { works: true, problem: null };
  }
  return { works: row.lastUsedAt !== null && row.lastUsedAt >= row.connectedAt ? true : null, problem: null };
}

function toolStatuses(f: ProcessFacts): ToolStatus[] {
  const rows = new Map(f.integrations.map((r) => [r.providerId, r]));
  return TOOL_IDS.filter((id) => f.toolIds.includes(id) || rows.has(id)).map((id) => {
    const row = rows.get(id);
    return {
      id,
      ...TOOL_TEXT[id],
      chosen: f.guided.tools ? f.guided.tools.includes(id) : row !== undefined,
      connected: row !== undefined,
      account: row?.account ?? null,
      ...(row ? connectionState(TOOL_TEXT[id].label, row) : { works: null, problem: null }),
    };
  });
}

// ─── steps ───────────────────────────────────────────────────────────

type Standing = { done: boolean; note?: string | null };

const allGoals = (tree: GoalTreeView): GoalL2[] => [...tree.l1s, ...tree.assigned].flatMap((l1) => l1.l2s ?? []);

function recentEvidence(f: ProcessFacts): EvidenceView[] {
  const since = new Date(f.now.getTime() - EVIDENCE_DAYS * DAY_MS).toISOString();
  return f.evidence.filter((e) => e.starredAt >= since);
}

function connectSteps(f: ProcessFacts): Standing[] {
  const chosen = toolStatuses(f).filter((t) => t.chosen);
  const connected = chosen.filter((t) => t.connected);
  const broken = connected.filter((t) => t.works === false);
  const all = chosen.length > 0 && connected.length === chosen.length;
  return [
    { done: chosen.length > 0, note: listed(chosen.map((t) => t.label)) },
    { done: all, note: chosen.length === 0 ? null : all ? "All connected" : `${connected.length} of ${chosen.length} connected` },
    {
      done: all && connected.every((t) => t.works),
      note: broken.length > 0
        ? `${listed(broken.map((t) => t.label))} ${broken.length === 1 ? "isn't" : "aren't"} working`
        : all && connected.every((t) => t.works) ? "All working" : null,
    },
  ];
}

function goalSteps(f: ProcessFacts): Standing[] {
  const goals = f.tree.l1s.flatMap((l1) => l1.l2s ?? []);
  const any = goals.length > 0;
  const problems = checkGoalPlan(f).issues.filter((i) => i.kind !== "tracker" && i.severity !== "tip").length;
  const bare = goals.filter((g) => !f.specs.has(g.id)).length;
  return [
    { done: any, note: any ? `${plural(goals.length, "goal")}, ${plural(f.tree.l1s.length, "objective")}` : null },
    { done: any && problems === 0, note: !any ? null : problems === 0 ? "All good" : `${plural(problems, "thing")} to fix` },
    { done: any && bare === 0, note: !any ? null : bare === 0 ? "Every goal has one" : `${bare} of ${plural(goals.length, "goal")} ${bare === 1 ? "has" : "have"} none` },
    {
      done: any && bare === 0 && f.questions.length === 0,
      note: f.questions.length > 0 ? `${plural(f.questions.length, "goal")} waiting for answers` : any && bare === 0 ? "Nothing to answer" : null,
    },
  ];
}

function evidenceSteps(f: ProcessFacts): Standing[] {
  const recently = new Date(f.now.getTime() - LOGGED_DAYS * DAY_MS).toISOString();
  const owed = f.health.groups.flatMap((g) => g.goals).filter((r) =>
    (r.status === GOAL_STATUS.BEHIND || r.status === GOAL_STATUS.NOT_LOGGED)
    && r.variant !== "auto"
    && !(r.lastActivityAt && r.lastActivityAt >= recently)).length;
  const items = recentEvidence(f);
  const any = items.length > 0;
  const unmatched = items.filter((e) => e.goalIds === undefined).length;
  const silent = items.filter((e) => !e.impact.trim()).length;
  return [
    { done: owed === 0, note: owed === 0 ? "Nothing owed" : `${plural(owed, "goal")} to log` },
    { done: any, note: any ? `${items.length} starred` : null },
    { done: any && unmatched === 0, note: !any ? null : unmatched === 0 ? "All matched" : `${unmatched} to match` },
    { done: any && silent === 0, note: !any ? null : silent === 0 ? "All have a note" : `${silent} without a note` },
  ];
}

/** The stored plan, without goals that no longer exist. */
export function livePlan(guided: GuidedView, tree: GoalTreeView): { status: "draft" | "active"; goals: CompletionPlanGoal[] } | null {
  if (!guided.plan) return null;
  const ids = new Set(allGoals(tree).map((g) => g.id));
  const goals = guided.plan.goals.filter((g) => ids.has(g.goalId));
  return goals.length > 0 ? { status: guided.plan.status, goals } : null;
}

function planSteps(f: ProcessFacts): Standing[] {
  const plan = livePlan(f.guided, f.tree);
  const actions = plan?.goals.flatMap((g) => g.actions) ?? [];
  const done = actions.filter((a) => a.doneAt).length;
  const active = plan?.status === "active";
  return [
    { done: plan !== null, note: plan ? plural(plan.goals.length, "goal") : null },
    { done: active, note: active ? plural(actions.length, "action") : plan ? "Drafted, not saved yet" : null },
    { done: active && done === actions.length, note: active ? `${done} of ${actions.length} done` : null },
  ];
}

const STANDINGS: Record<ProcessId, (f: ProcessFacts) => Standing[]> = {
  connect: connectSteps,
  goals: goalSteps,
  evidence: evidenceSteps,
  plan: planSteps,
};

export const skipKey = (process: ProcessId, step: string) => `${process}:${step}`;

function stepsOf(id: ProcessId, f: ProcessFacts): ProcessStep[] {
  const standings = STANDINGS[id](f);
  const skipSince = f.now.getTime() - SKIP_DAYS * DAY_MS;
  let found = false;
  return STEP_IDS[id].map((step, i): ProcessStep => {
    const { done, note } = standings[i]!;
    const skippedAt = f.guided.skipped?.[skipKey(id, step)];
    let state: ProcessStep["state"] = done ? "done" : skippedAt && skippedAt.getTime() > skipSince ? "skipped" : "later";
    if (state === "later" && !found) {
      found = true;
      state = "now";
    }
    return { id: step, ...STEP_TEXT[step], state, note: note || null };
  });
}

function summarize(id: ProcessId, steps: ProcessStep[]): ProcessSummary {
  return {
    id,
    ...TEXT[id],
    done: steps.filter((s) => s.state === "done" || s.state === "skipped").length,
    total: steps.length,
    now: steps.find((s) => s.state === "now")?.title ?? null,
  };
}

export const processList = (f: ProcessFacts): ProcessSummary[] => PROCESS_IDS.map((id) => summarize(id, stepsOf(id, f)));

export function processDetail(id: ProcessId, f: ProcessFacts): ProcessDetail {
  const steps = stepsOf(id, f);
  const then = PROCESS_IDS[PROCESS_IDS.indexOf(id) + 1];
  const base: ProcessDetail = {
    ...summarize(id, steps),
    steps,
    then: then ? { id: then, title: TEXT[then].title } : null,
    notes: [],
  };
  switch (id) {
    case "connect":
      return { ...base, connect: { settingsUrl: f.settingsUrl, tools: toolStatuses(f) } };
    case "goals": {
      const waiting = f.tree.l1s.flatMap((l1) => l1.l2s ?? [])
        .filter((g) => (f.specs.get(g.id)?.approval as { status?: unknown } | undefined)?.status === "pending").length;
      return {
        ...base,
        notes: waiting > 0 ? [`${plural(waiting, "tracker")} ${waiting === 1 ? "is" : "are"} waiting for approval.`] : [],
        goals: { objectives: f.tree.l1s.length, goals: f.tree.l1s.reduce((n, l1) => n + (l1.l2s ?? []).length, 0), questions: [...f.questions] },
      };
    }
    case "evidence":
      return {
        ...base,
        evidence: {
          items: recentEvidence(f).map(({ id: item, ref, title, date, impact, goalIds }) => ({ id: item, ref, title, date, impact, ...(goalIds ? { goalIds } : {}) })),
          goals: allGoals(f.tree).map((g) => ({ id: g.id, title: g.title })),
        },
      };
    case "plan": {
      const plan = livePlan(f.guided, f.tree);
      const titles = new Map(allGoals(f.tree).map((g) => [g.id, g.title]));
      return {
        ...base,
        plan: {
          status: plan?.status ?? "none",
          goals: (plan?.goals ?? []).map((g) => ({
            goalId: g.goalId,
            title: titles.get(g.goalId)!,
            tier: g.tier,
            actions: g.actions.map((a) => ({ id: a.id, title: a.title, due: a.due, done: a.doneAt !== null })),
          })),
          candidates: planCandidates(f),
        },
      };
    }
  }
}

// ─── completion plan ─────────────────────────────────────────────────

/** Goals with a tier above the current one to aim for. */
export function planCandidates(f: Pick<ProcessFacts, "tree" | "health" | "specs">): PlanCandidate[] {
  const tierOf = new Map(f.health.groups.flatMap((g) => g.goals).map((r) => [r.id, r.tier?.tier ?? null]));
  return allGoals(f.tree).flatMap((g): PlanCandidate[] => {
    const spec = f.specs.get(g.id);
    const ladder = spec ? projectSpec(spec as Parameters<typeof projectSpec>[0])?.tiers : null;
    const current = (tierOf.get(g.id) ?? null) as GoalTier | null;
    const rank = current ? TIER_ORDER.indexOf(current) : 0;
    const targets = (ladder ?? [])
      .filter((t) => t.criterion?.trim() && TIER_ORDER.indexOf(t.key) > rank)
      .map((t) => ({ tier: t.key, criterion: t.criterion }));
    return targets.length > 0 ? [{ goalId: g.id, title: g.title, dueDate: g.dueDate || null, current, targets }] : [];
  });
}

const MAX_TITLE = 300;
const clip = (s: string) => (s.length > MAX_TITLE ? `${s.slice(0, MAX_TITLE - 1)}…` : s);

/**
 * First actions towards a tier, from what the goal's own data says is
 * missing: open questions, missed periods, the distance to the target, the
 * tier's criterion and evidence for it. A start to edit, not advice.
 */
export function draftActions(input: {
  detail: GoalDetail;
  target: PlanCandidate["targets"][number];
  dueDate: string | null;
  /** Labels of missed plan periods, oldest first. */
  missed: readonly string[];
  hasQuestions: boolean;
  hasEvidence: boolean;
  now: Date;
}): Array<{ title: string; due: string }> {
  const { detail, target, missed, now } = input;
  const today = now.getTime();
  const yearEnd = Date.UTC(now.getUTCFullYear(), 11, 31);
  const due = input.dueDate ? Date.parse(input.dueDate) : NaN;
  // A cycle is a calendar year, so a goal with no date (or a past one) ends with it.
  const end = Math.max(Number.isFinite(due) && due > today ? due : yearEnd, today + DAY_MS);
  const soon = isoDay(Math.min(end, today + 7 * DAY_MS));
  /** Days before the end, but never before tomorrow. */
  const before = (days: number) => isoDay(Math.max(today + DAY_MS, end - days * DAY_MS));

  const out: Array<{ title: string; due: string }> = [];
  if (input.hasQuestions) out.push({ title: "Answer the tracker's setup questions", due: soon });
  if (missed.length > 0) {
    const shown = missed.slice(0, 3);
    out.push({ title: `Fill in ${listed(missed.length > 3 ? [...shown, `${missed.length - 3} more`] : shown)}`, due: soon });
  }
  const gap = gapToNextTier(detail);
  if ("numericGap" in gap && gap.numericGap && gap.numericGap.remaining > 0 && !gap.automatic) {
    const { remaining, unit, window } = gap.numericGap;
    out.push({ title: `Log ${remaining} more${unit ? ` ${unit}` : ""} for ${window}`, due: before(14) });
  }
  out.push({ title: clip(`Reach: ${target.criterion}`), due: before(14) });
  if (!input.hasEvidence) out.push({ title: "Star work that proves it", due: before(7) });
  return out;
}
