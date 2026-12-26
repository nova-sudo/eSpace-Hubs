/**
 * What a change does, in the person's words, for its confirmation: a title
 * that names the action, and what is there now next to what will be. Read
 * only. The arguments themselves are listed by `describeCall` (tools.ts).
 */

import { isAssignedGoalId } from "@espace-devhub/shared/goal-specs";
import type { McpData, RawEntry } from "../mcp/data.js";
import { applyChecklistEdit, checklistState, managementPlan, periodForm, pickWindow, planGrid, type ChecklistEdit } from "../mcp/entries.js";
import { checkReading, loggingGuide } from "../mcp/logging.js";
import { counterWindow, isLimit, logged, manualUnit, numericTarget, targetStanding, withUnit } from "../mcp/standing.js";
import { dated, entryInWords } from "../mcp/submissions.js";
import type { McpManagerActions } from "../mcp/manager-actions.js";
import { levelsOf, samePolicy } from "../mcp/manager-policy-tools.js";
import { entriesOf, logTarget } from "../mcp/parts.js";
import { changeSettings, type SettingsChange } from "../mcp/tracker-settings.js";
import type { McpPrincipal } from "../mcp/tokens.js";
import { findGoal } from "../mcp/tree-edit.js";
import { words } from "./tools.js";

type Args = Record<string, unknown>;
type Spec = Record<string, unknown> | null;

export interface Change {
  title: string;
  /** What will be different: "4 to 5 sessions so far, target 6". */
  effect?: string;
  /** What an argument's value is now, by the argument's label. */
  was?: Record<string, string>;
}

/** Every write the agent can ask for, named as what it does. agent.test.ts checks that none is missing. */
export const ACTIONS: Record<string, string> = {
  create_goal: "Add a goal",
  update_goal: "Change a goal",
  record_reading: "Log an entry",
  log_evidence: "Star work as evidence",
  star_evidence: "Star work as evidence",
  link_evidence: "Match evidence to goals",
  import_goals: "Replace all your goals",
  delete_goal: "Delete a goal",
  delete_entry: "Delete an entry you logged",
  remove_tracker: "Remove a goal's tracker",
  fill_period: "Fill in a period of your plan",
  update_checklist: "Update a checklist",
  answer_goal_context: "Answer a goal's setup questions",
  acknowledge_grade: "Mark your manager's grade as seen",
  mark_notifications_read: "Mark notifications as read",
  publish_to_github: "Create GitHub issues from your plan",
  update_process: "Save your place in this guide",
  check_integrations: "Test your connected tools",
  draft_completion_plan: "Draft your plan",
  tick_plan_action: "Mark a plan action as done",
  update_plan_actions: "Change your plan's actions",
  remove_from_plan: "Take something out of your plan",
  unstar_evidence: "Remove starred work",
  add_snapshot_note: "Write on a saved week",
  update_notification_settings: "Change your notifications",
  unlink_github_issue: "Stop following a GitHub issue",
  republish_github_issue: "Create a new GitHub issue in place of one",
  add_report_note: "Save a 1:1 note",
  update_report_note: "Change a 1:1 note",
  delete_report_note: "Delete a 1:1 note",
  archive_shared_goal: "Archive a shared goal",
  update_tracker_settings: "Change a goal's setup",
  hand_over_goal: "Hand a goal over",
  add_claim: "Ask your manager to confirm this",
  withdraw_claim: "Take back what you asked your manager to confirm",
  set_tier_policy: "Write the levels for a goal code",
  remove_tier_policy: "Remove the levels for a goal code",
};

const ENTRIES = 1000;
const say = (v: unknown) => (v === undefined || v === null || v === "" ? "empty" : typeof v === "boolean" ? (v ? "yes" : "no") : dated(String(v)));

const SO_FAR: Record<string, string> = {
  cycle: " so far", week: " this week", "two weeks": " these two weeks", month: " this month", quarter: " this quarter", year: " this year", period: " this period",
};

/** The goal's number before and after, or null when it isn't one the entries make. */
function numbers(spec: Spec, before: RawEntry[], after: RawEntry[], dueDate: string | null, now: number, at: number): string | null {
  if (!spec) return null;
  // An entry for a period that is over changes that period's number, not this one's.
  const window = spec.widget === "COUNTER" ? counterWindow(spec, now) : null;
  const past = window !== null && at < window.start;
  const when = past ? at : now;
  const [a, b] = [logged(spec, before, dueDate, when), logged(spec, after, dueDate, when)];
  const fact = b ?? a;
  if (!fact) return null;
  const adds = fact.span !== undefined;
  const unit = spec.widget === "SCALE" ? "of 5" : fact.unit || (spec.widget === "DATE_LOG" ? "entries" : "");
  const [from, to] = [a?.have ?? (adds ? 0 : null), b?.have ?? (adds ? 0 : null)];
  const target = numericTarget(spec);
  const goal = target ? `, ${isLimit(target.op) ? "limit" : "target"} ${withUnit(target.value, fact.unit === "%" ? "%" : "")}` : "";
  if (to === null) return from === null ? null : `${withUnit(from, unit)} now, no entry left after`;
  if (from === null) return `First entry: ${withUnit(to, unit)}${goal}`;
  if (from === to && !adds) return `Your latest stays ${withUnit(to, unit)}${goal}`;
  if (from === to) return `Stays at ${withUnit(to, unit)}${goal}`;
  const span = !adds ? "" : past ? " in that period" : (SO_FAR[fact.span!] ?? "");
  const standing = (entries: RawEntry[]) => (past ? null : targetStanding({ spec, entries, saved: null, dueDate, now }));
  const [was, is] = [standing(before), standing(after)];
  // Say it when the change is what tips it.
  const tips = is && is.verdict !== was?.verdict && ["met", "over_limit"].includes(is.verdict) ? `. ${is.label}` : "";
  return `${Math.round(from * 10) / 10} to ${withUnit(to, unit)}${span}${goal}${tips}`;
}

function readingTitle(spec: Spec, value: unknown): string {
  switch (spec?.widget) {
    case "COUNTER": return Number(value) < 0 ? `Take off ${withUnit(-Number(value), manualUnit(spec))}` : `Add ${withUnit(Number(value), manualUnit(spec))}`;
    case "SCALE": return `Rate it ${Number(value)} of 5`;
    case "DATE_LOG": return `Log ${dated(String(value))}`;
    case "INCIDENT_LOG": return (value as Args).severity ? "Log an incident" : "Log how much was delivered";
    case "BEFORE_AFTER": return "Log before and after";
    default: return "Add an entry";
  }
}

const SHORT = 80;
/** update_goal's arguments and what the tree calls them. */
const FIELDS: Record<string, string> = { start_date: "startDate", due_date: "dueDate" };

export async function changeOf(data: McpData, principal: McpPrincipal, name: string, args: Args, now: Date, manager?: McpManagerActions): Promise<Change | null> {
  const title = ACTIONS[name];
  if (!title) return null;
  const goalId = String(args.goal_id ?? "");
  const treeOf = () => data.goalTree(principal);
  const dueOf = async (id: string) => {
    const tree = await treeOf();
    return findGoal([...tree.l1s, ...tree.assigned], id)?.dueDate || null;
  };
  switch (name) {
    case "record_reading": {
      const [whole, all, dueDate] = await Promise.all([data.goalSpec(principal, goalId), data.goalInputs(principal, goalId, ENTRIES), dueOf(goalId)]);
      const target = logTarget(whole, goalId, args.part as string | number | undefined);
      const [spec, entries] = [target.spec, entriesOf(target, all)];
      const value = checkReading(loggingGuide(spec), args.value);
      const ts = typeof args.date === "string" ? Date.parse(`${args.date}T12:00:00.000Z`) : now.getTime();
      const added = { id: "new", ts, value, note: null, source: "mcp" };
      const effect = numbers(spec, entries, [added, ...entries], dueDate, now.getTime(), ts);
      return { title: readingTitle(spec, value), ...(effect ? { effect } : {}) };
    }
    case "delete_entry": {
      const [spec, all, dueDate] = await Promise.all([data.goalSpec(principal, goalId), data.goalInputs(principal, goalId, ENTRIES), dueOf(goalId)]);
      const entry = all.find((e) => e.id === args.entry_id);
      if (!entry) return { title };
      const left = all.filter((e) => e !== entry);
      const key = (e: RawEntry) => (e.value as Args | null)?.periodKey;
      const whole = typeof entry.value === "object" && entry.value !== null && ("items" in entry.value || "values" in entry.value);
      const effect = whole
        ? left.some((e) => key(e) === key(entry)) ? "The save before it counts again" : "Nothing is left saved there"
        : numbers(spec, all, left, dueDate, now.getTime(), entry.ts);
      return { title, ...(effect ? { effect } : {}) };
    }
    case "update_goal": {
      const tree = await treeOf();
      const goal = [...tree.l1s, ...tree.l1s.flatMap((l1) => l1.l2s ?? [])].find((g) => g.id === goalId) as unknown as Args | undefined;
      const was = Object.fromEntries(
        Object.keys(args).filter((k) => k !== "goal_id").map((k) => [k, goal?.[FIELDS[k] ?? k]] as const)
          .map(([k, v]) => [words(k), say(v)] as const).filter(([, v]) => v.length <= SHORT),
      );
      return { title: tree.l1s.some((l1) => l1.id === goalId) ? "Change an objective" : title, was };
    }
    case "create_goal":
      return { title: args.parent_id ? title : "Add an objective" };
    case "delete_goal": {
      const objective = (await treeOf()).l1s.find((l1) => l1.id === goalId);
      const n = objective?.l2s?.length ?? 0;
      return objective ? { title: "Delete an objective", ...(n ? { effect: `Its ${n === 1 ? "goal goes" : `${n} goals go`} with it` } : {}) } : { title, effect: "Its tracker and entries no longer show" };
    }
    case "import_goals": {
      const { l1s } = await treeOf();
      const n = l1s.reduce((sum, l1) => sum + (l1.l2s?.length ?? 0), 0);
      return { title: l1s.length ? title : "Add your goals", ...(l1s.length ? { effect: `Your ${n} goals now move to Past cycles, and their trackers don't carry over` } : {}) };
    }
    case "remove_tracker":
      return { title, effect: "The goal and its entries stay, but nothing measures it until a new tracker is set up" };
    case "tick_plan_action":
      return { title: args.done === false ? "Open a plan action again" : title };
    case "acknowledge_grade":
      return { title: args.disagree ? "Dispute your manager's grade" : title, ...(args.disagree ? { effect: "Your manager is told at once" } : {}) };
    case "update_checklist": {
      const target = logTarget(await data.goalSpec(principal, goalId), goalId, args.part as string | number | undefined);
      const spec = target.spec ?? {};
      const [all, answers] = await Promise.all([data.goalInputs(principal, goalId, ENTRIES), data.goalContextAnswers(principal, goalId)]);
      const { items } = checklistState(spec, entriesOf(target, all), target.part ? {} : answers, now.getTime());
      const next = applyChecklistEdit(items, args as ChecklistEdit, (i) => `new-${i}`).items;
      const done = (list: typeof items) => `${list.filter((i) => i.done).length} of ${list.length} done`;
      return { title, effect: `${done(items)} to ${done(next)}` };
    }
    case "fill_period": {
      const [whole, all] = await Promise.all([data.goalSpec(principal, goalId), data.goalInputs(principal, goalId, ENTRIES)]);
      const { spec, entries } = args.track === "management" ? managementPlan(whole ?? {}, all, now.getTime()) : { spec: whole ?? {}, entries: all };
      const grid = planGrid(spec, entries, now.getTime());
      const form = periodForm(spec, grid, pickWindow(grid, args.period as string | number | undefined), entries);
      const field = (id: string) => form.fields.find((f) => f.id === id || f.label.toLowerCase() === id.trim().toLowerCase());
      const lines = Object.entries((args.values ?? {}) as Args).flatMap(([id, v]) => {
        const f = field(id);
        const now = say(f && form.values[f.id]);
        return f && now !== say(v) ? [`${f.label}: ${now.slice(0, SHORT)} to ${say(v)}`] : [];
      });
      return { title: form.window ? `Fill in ${form.window.label} of your plan` : title, ...(lines.length ? { effect: lines.join("\n") } : {}) };
    }
    case "update_tracker_settings": {
      const { goal_id: _, ...change } = args;
      const { changed } = changeSettings(goalId, (await data.goalSpec(principal, goalId)) as Args | null, change as SettingsChange);
      return { title, effect: changed.map((c) => `${c.what}: ${c.was} to ${c.now}`).join("\n") };
    }
    case "hand_over_goal":
      return args.to === "me"
        ? { title: "Take a goal back", effect: "You log and answer for it again" }
        : { title, effect: "They judge it, and you stop logging it" };
    case "add_claim":
      return {
        title: args.kind === "defect" ? "Dispute a defect" : args.kind === "explanation" ? "Explain a number to your manager" : title,
        effect: args.kind === "defect" ? "It stops counting only if your manager confirms" : "Your manager is asked to confirm. The number stays as it is",
      };
    case "set_tier_policy":
    case "remove_tier_policy": {
      if (!manager?.policies) return { title };
      const { policies, codes } = await manager.policies(principal);
      const code = String(args.code ?? "");
      const used = codes.find((c) => c.code.toLowerCase() === code.trim().toLowerCase());
      const old = policies.find((p) => samePolicy(p, code, String(args.year ?? now.getUTCFullYear())));
      const lines = name === "set_tier_policy"
        ? ([["levels", old?.finalTiers], ["levels_per_period", old?.cadenceTiers]] as const).flatMap(([key, ladder]) => {
            const before = levelsOf(ladder ?? null);
            return Object.keys((args[key] ?? {}) as Args).map((k) => `${words(k)}${key === "levels" ? "" : ", each period"} was: ${say(before?.[k])}`);
          })
        : [];
      const reach = used ? `Applies to ${count(used.goals, "goal")} of ${count(used.people, "person", "people")}, across the company` : null;
      return { title, effect: [reach, ...lines].filter(Boolean).join("\n") };
    }
    default:
      return { title };
  }
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What delete_entry would take back. */
export interface Undo {
  goalId: string;
  entryId: string;
  /** "25 Dec 2026: 2", and the goal it is on. */
  what: string;
  goal: string;
}

/** The entry a save made, in words, or null when it can't be deleted again. */
export async function undoOf(data: McpData, principal: McpPrincipal, goalId: string, entryId: string): Promise<Undo | null> {
  // A shared goal's entries stay: a manager's lateness report counts them.
  if (isAssignedGoalId(goalId)) return null;
  const [tree, spec, entries] = await Promise.all([data.goalTree(principal), data.goalSpec(principal, goalId), data.goalInputs(principal, goalId, ENTRIES)]);
  const entry = entries.find((e) => e.id === entryId);
  const goal = findGoal(tree.l1s, goalId);
  return entry && entry.source !== "github" && goal ? { goalId, entryId, what: entryInWords(spec, entry).replace(/^\d{4}-\d{2}-\d{2}/, dated), goal: goal.title } : null;
}
