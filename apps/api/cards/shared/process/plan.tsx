/** Goal Completion Plan: choose targets, adjust the drafted actions, then tick them off. */

import { useState } from "preact/hooks";
import type { PlanAction, PlanGoal } from "../../../src/modules/mcp/process-model.js";
import {
  ActionButton, Badge, Button, CheckRow, Choice, Footer, Message, Meter, Row, Rows, Section, TIERS, TextField,
  askAssistant, callTool, can, tellAssistant, useAction, useDates, type Tier,
} from "../../lib/index.js";
import type { StepProps } from "./frame.js";

const tierLabel = (t: string) => TIERS.find((x) => x.value === t)?.label ?? t;
const SKIP = "skip";

export function ChooseTargets({ process, next }: StepProps) {
  const { candidates, goals } = process.plan!;
  const date = useDates();
  const [picks, setPicks] = useState<Record<string, Tier | typeof SKIP>>(() => Object.fromEntries(
    candidates.map((c) => {
      const planned = goals.find((g) => g.goalId === c.goalId)?.tier;
      // Goals already in the plan keep their target; a first plan aims one tier up everywhere.
      return [c.goalId, planned ?? (goals.length > 0 ? SKIP : c.targets[0]!.tier)];
    }),
  ));
  const chosen = candidates.filter((c) => picks[c.goalId] !== SKIP);
  const draft = useAction(async () => {
    // A planned goal set to "Leave out" goes; one this list can't show stays.
    const out = goals.filter((g) => picks[g.goalId] === SKIP).map((g) => g.goalId);
    await callTool("draft_completion_plan", {
      targets: chosen.map((c) => ({ goal_id: c.goalId, tier: picks[c.goalId] })),
      ...(out.length > 0 ? { leave_out: out } : {}),
    });
    void tellAssistant(`Drafted a completion plan for ${chosen.map((c) => `"${c.title}" (${tierLabel(picks[c.goalId]!)})`).join(", ")}.`);
    await next();
  });
  if (candidates.length === 0) {
    return <Message tone="lemon">No goal has tiers to aim for yet. Set up trackers first: they say what each tier takes.</Message>;
  }
  return (
    <>
      <ul class="rows">
        {candidates.map((c) => {
          const pick = picks[c.goalId]!;
          const criterion = c.targets.find((t) => t.tier === pick)?.criterion;
          return (
            <li class="row target" key={c.goalId}>
              <Choice label={c.title} value={pick}
                options={[...c.targets.map((t) => ({ value: t.tier as Tier | typeof SKIP, label: tierLabel(t.tier) })), { value: SKIP, label: "Leave out" }]}
                onChange={(v) => setPicks((p) => ({ ...p, [c.goalId]: v }))} />
              <span class="hint">
                {criterion ? `Takes: ${criterion}` : [c.current ? `Now ${tierLabel(c.current).toLowerCase()}` : "Not graded yet", c.dueDate && `due ${date(c.dueDate)}`].filter(Boolean).join(", ")}
              </span>
            </li>
          );
        })}
      </ul>
      <Footer>
        <ActionButton action={{ ...draft, done: false }} disabled={chosen.length === 0}>Draft my plan</ActionButton>
      </Footer>
    </>
  );
}

const SHARPEN =
  "Make my eSpace Hubs completion plan more concrete. Read it with open_process (process: plan) and get_goal for each goal, then rewrite the actions so each is one thing I can finish by a date. Show me the new plan, save it with save_completion_plan once I agree, then open the plan process again.";

const forTool = (goals: readonly PlanGoal[]) => goals.map((g) => ({
  goal_id: g.goalId,
  tier: g.tier,
  actions: g.actions.map((a) => ({ id: a.id || undefined, title: a.title, due: a.due ?? undefined, done: a.done })),
}));

export function ReviewActions({ process, next }: StepProps) {
  const plan = process.plan!;
  const [goals, setGoals] = useState(plan.goals);
  const [off, setOff] = useState<ReadonlySet<PlanAction>>(new Set());
  const change = (goalId: string, edit: (actions: PlanAction[]) => PlanAction[]) =>
    setGoals((gs) => gs.map((g) => (g.goalId === goalId ? { ...g, actions: edit(g.actions) } : g)));
  const kept = goals
    .map((g) => ({ ...g, actions: g.actions.filter((a) => !off.has(a) && a.title.trim()) }))
    .filter((g) => g.actions.length > 0);
  const count = kept.reduce((n, g) => n + g.actions.length, 0);
  const save = useAction(async () => {
    await callTool("save_completion_plan", { goals: forTool(kept) });
    void tellAssistant(`Saved a completion plan with ${count} actions on ${kept.length} goals.`);
    await next();
  });
  const ask = useAction(() => askAssistant(SHARPEN));
  if (goals.length === 0) return <p class="sub">Choose your targets first.</p>;
  return (
    <>
      {goals.map((g) => (
        <Section key={g.goalId} title={g.title} right={<Badge tone={TIERS.find((t) => t.value === g.tier)?.tone}>{tierLabel(g.tier)}</Badge>}>
          <ul class="rows">
            {g.actions.map((a, i) => (
              <EditAction key={a.id || i} action={a} on={!off.has(a)}
                onToggle={(on) => setOff((s) => {
                  const n = new Set(s);
                  if (on) n.delete(a);
                  else n.add(a);
                  return n;
                })}
                onChange={(next) => change(g.goalId, (xs) => xs.map((x) => (x === a ? next : x)))} />
            ))}
          </ul>
          <button type="button" class="more"
            onClick={() => change(g.goalId, (xs) => [...xs, { id: "", title: "", due: null, done: false }])}>
            Add an action
          </button>
        </Section>
      ))}
      <Footer>
        <ActionButton action={{ ...save, done: false }} disabled={count === 0}>{`Save plan, ${count} ${count === 1 ? "action" : "actions"}`}</ActionButton>
        {can.sendMessage() && <ActionButton action={ask} kind="secondary" doneLabel="Asked in the chat">Make it more concrete</ActionButton>}
      </Footer>
    </>
  );
}

function EditAction({ action: a, on, onToggle, onChange }: {
  action: PlanAction;
  on: boolean;
  onToggle: (on: boolean) => void;
  onChange: (action: PlanAction) => void;
}) {
  const date = useDates();
  const [editing, setEditing] = useState(!a.title);
  if (editing) {
    return (
      <li class="row edit">
        <TextField label="Action" value={a.title} maxLength={300} onChange={(title) => onChange({ ...a, title })} />
        <TextField label="By" type="date" value={a.due ?? ""} onChange={(due) => onChange({ ...a, due: due || null })} />
        <div><Button size="sm" kind="secondary" disabled={!a.title.trim()} onClick={() => setEditing(false)}>Done</Button></div>
      </li>
    );
  }
  return (
    <li class="row row-line">
      <div class="grow"><CheckRow label={a.title} hint={a.due ? `By ${date(a.due)}` : "No date"} checked={on} onChange={onToggle} /></div>
      <Button size="sm" kind="secondary" label={`Change ${a.title}`} onClick={() => setEditing(true)}>Change</Button>
    </li>
  );
}

export function WorkThrough({ process, stay }: StepProps) {
  const { goals, status } = process.plan!;
  const date = useDates();
  const [ticked, setTicked] = useState<Record<string, boolean>>({});
  const today = new Date().toISOString().slice(0, 10);
  const tick = useAction(async (action: PlanAction, done: boolean) => {
    setTicked((t) => ({ ...t, [action.id]: done }));
    try {
      await callTool("tick_plan_action", { action_id: action.id, done });
      void tellAssistant(`${done ? "Finished" : "Reopened"} the plan action "${action.title}".`);
      await stay();
    } finally {
      setTicked({});
    }
  });
  if (status !== "active") return <p class="sub">Save your plan first. Then you tick things off here.</p>;
  const isDone = (a: PlanAction) => ticked[a.id] ?? a.done;
  const all = goals.flatMap((g) => g.actions.map((a) => ({ ...a, goal: g.title })));
  const open = all.filter((a) => !isDone(a)).sort((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999"));
  const finished = all.filter(isDone);
  return (
    <>
      <Meter value={finished.length} max={all.length} label="Plan actions done" />
      <Rows items={open} initial={6} render={(a) => (
        <li class="row row-line" key={a.id}>
          <div class="grow">
            <CheckRow label={a.title} hint={[a.goal, a.due && `by ${date(a.due)}`].filter(Boolean).join(" · ")} checked={false} disabled={tick.busy}
              onChange={() => void tick.run(a, true)} />
          </div>
          {a.due && a.due < today && <Badge tone="peach">Late</Badge>}
        </li>
      )} />
      {finished.length > 0 && (
        <ul class="rows">
          <Row title={`Finished: ${finished.length}`} detail={finished.map((a) => (
            <CheckRow key={a.id} label={a.title} hint={a.goal} checked disabled={tick.busy} onChange={() => void tick.run(a, false)} />
          ))} />
        </ul>
      )}
      {tick.error && <Message tone="peach">{tick.error}</Message>}
    </>
  );
}

