/**
 * Assign a shared goal: pick the schedule, what to fill in and the people,
 * check the plan, assign. open_assign_goal starts it from picks;
 * preview_shared_goal starts it from a plan the composer already wrote.
 */

import { useState } from "preact/hooks";
import type { AssignablePeople, SharedGoalPreview } from "../../src/modules/mcp/manager-action-views.js";
import type { PlanCadence, QuickPlan, QuickPlanField } from "../../src/modules/mcp/shared-goal-plan.js";
import {
  ActionButton, Card, CheckRow, Choice, ConfirmButton, Footer, Form, Header, Message, NumberField, PickList, Saved, Section,
  TextField, ToolView, callTool, mountCard, tellAssistant, useAction, useDates, type CardProps,
} from "../lib/index.js";
import { useCanManage } from "../shared/manager-actions.js";

interface OpenData {
  draft: { title: string; plan: Partial<QuickPlan>; assigneeIds: string[] };
  people: AssignablePeople;
}
type Data = OpenData | SharedGoalPreview;
type Assigned = { title: string; assignedTo: string[] };

const CADENCES: ReadonlyArray<{ value: PlanCadence; label: string; periods: number; noun: string }> = [
  { value: "weekly", label: "Weekly", periods: 12, noun: "weeks" },
  { value: "biweekly", label: "Every 2 weeks", periods: 6, noun: "times" },
  { value: "monthly", label: "Monthly", periods: 3, noun: "months" },
  { value: "quarterly", label: "Quarterly", periods: 4, noun: "quarters" },
];
const PRESETS: readonly QuickPlanField[] = [
  { kind: "checkbox", label: "Done" },
  { kind: "text", label: "What was done" },
  { kind: "link", label: "Link to the work" },
  { kind: "counter", label: "How many" },
  { kind: "scale", label: "Score from 1 to 5" },
];
const KIND_HINT: Partial<Record<QuickPlanField["kind"], string>> = {
  checkbox: "A tick", text: "A short answer", link: "A URL", counter: "A count", scale: "A 1 to 5 pick",
  number: "A number", date: "A date", select: "One of a list",
};

const cadenceOf = (c: string | null | undefined) => CADENCES.find((x) => x.value === c);
const people = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;

function AssignGoal({ data }: CardProps<Data>) {
  const canManage = useCanManage();
  const [assigned, setAssigned] = useState<Assigned | null>(null);
  if (assigned) {
    return (
      <Card>
        <Saved title={`Assigned "${assigned.title}" to ${people(assigned.assignedTo.length)}`}>
          {assigned.assignedTo.join(", ")}. They've been notified.
        </Saved>
      </Card>
    );
  }
  if ("spec" in data) {
    return (
      <Card>
        <Header title={data.title} sub="Check the plan, then pick who gets it" />
        <PlanView plan={data} />
        {canManage && (
          <ToolView<{ people: AssignablePeople }> tool="list_assignable_people">
            {(r) => <PickAndAssign plan={data} people={r.people} onAssigned={setAssigned} />}
          </ToolView>
        )}
      </Card>
    );
  }
  return <Builder data={data} onAssigned={setAssigned} />;
}

function PickAndAssign({ plan, people: list, onAssigned }: {
  plan: SharedGoalPreview;
  people: AssignablePeople;
  onAssigned: (a: Assigned) => void;
}) {
  const [ids, setIds] = useState<string[]>([]);
  const pool = usePeople(list);
  return (
    <>
      <PeoplePicker pool={pool} selected={ids} onChange={setIds} />
      <Footer><AssignButton plan={plan} ids={ids} onAssigned={onAssigned} /></Footer>
    </>
  );
}

function Builder({ data, onAssigned }: { data: OpenData; onAssigned: (a: Assigned) => void }) {
  const { draft } = data;
  const [title, setTitle] = useState(draft.title);
  const [cadence, setCadence] = useState<PlanCadence>(draft.plan.cadence ?? "monthly");
  const [periods, setPeriods] = useState<number | null>(draft.plan.periods ?? cadenceOf(draft.plan.cadence ?? "monthly")!.periods);
  const [start, setStart] = useState(draft.plan.start_date ?? "");
  // The assistant's fields come first and ticked; the presets it didn't use follow, unticked.
  const [fields, setFields] = useState(() => {
    const given = (draft.plan.fields ?? []).map((f) => ({ ...f, on: true }));
    const rest = PRESETS.filter((p) => !given.some((g) => g.kind === p.kind));
    return [...given, ...rest.map((p) => ({ ...p, on: given.length === 0 && p.kind === "checkbox" }))];
  });
  const [ids, setIds] = useState(draft.assigneeIds);
  const pool = usePeople(data.people);
  const [plan, setPlan] = useState<SharedGoalPreview | null>(null);
  const picked = fields.filter((f) => f.on && f.label.trim());

  const missing = !title.trim() ? "Give the goal a name."
    : !periods || periods < 1 || periods > 53 || !Number.isInteger(periods) ? "Pick how many times, from 1 to 53."
    : picked.length === 0 ? "Pick at least one thing to fill in."
    : ids.length === 0 ? "Pick at least one person."
    : null;

  const review = useAction(async () => {
    setPlan(await callTool<SharedGoalPreview>("preview_shared_goal", {
      title: title.trim(),
      plan: {
        cadence,
        periods,
        ...(start ? { start_date: start } : {}),
        ...(draft.plan.prompt ? { prompt: draft.plan.prompt } : {}),
        fields: picked.map(({ on: _on, ...f }) => ({ ...f, label: f.label.trim() })),
      },
    }));
  });

  if (!useCanManage()) {
    return <Card><Message>This connection can't assign goals. Reconnect eSpace Hubs with your team included and changes allowed.</Message></Card>;
  }
  if (plan) {
    const names = pool.list.filter((p) => ids.includes(p.id)).map((p) => p.name);
    return (
      <Card>
        <Header title={plan.title} sub={`For ${people(ids.length)}${names.length ? `: ${names.join(", ")}` : ""}`} onBack={() => { setPlan(null); review.reset(); }} />
        <PlanView plan={plan} />
        <Footer><AssignButton plan={plan} ids={ids} onAssigned={onAssigned} /></Footer>
      </Card>
    );
  }
  const setField = (i: number, change: Partial<(typeof fields)[number]>) =>
    setFields(fields.map((f, j) => (j === i ? { ...f, ...change } : f)));
  return (
    <Card>
      <Header title="Assign a goal" sub="Nothing is sent until you confirm" />
      <Form onSubmit={() => { if (!missing) void review.run(); }}>
        <TextField label="Goal" value={title} onChange={setTitle} placeholder="Give one tech talk a month" maxLength={300} />
        <Choice label="How often" options={CADENCES} value={cadence}
          onChange={(c) => { setCadence(c); setPeriods(cadenceOf(c)!.periods); }} />
        <NumberField label="How many times" value={periods} onChange={setPeriods} min={1} max={53} unit={cadenceOf(cadence)!.noun} />
        <TextField label="Starts" type="date" value={start} onChange={setStart} hint={start ? undefined : "Today, unless you pick a day."} />
        <Section title="What they fill in each time">
          {fields.map((f, i) => (
            <div key={i}>
              <CheckRow label={f.label || "Untitled"} hint={KIND_HINT[f.kind]} checked={f.on} onChange={(on) => setField(i, { on })} />
              {f.on && <TextField label="Wording" value={f.label} onChange={(label) => setField(i, { label })} maxLength={200} />}
            </div>
          ))}
        </Section>
        <PeoplePicker pool={pool} selected={ids} onChange={setIds} />
        <Footer>
          <ActionButton action={review} disabled={missing !== null}>Check the plan</ActionButton>
        </Footer>
        {missing && <p class="hint">{missing}</p>}
      </Form>
    </Card>
  );
}

/** My reports first; everyone else in the organization on request. */
function usePeople(initial: AssignablePeople) {
  const [list, setList] = useState(() => initial.filter((p) => p.canFill));
  const [everyone, setEveryone] = useState(false);
  const more = useAction(async () => {
    const all = await callTool<{ people: AssignablePeople }>("list_assignable_people", { everyone: true });
    setList(all.people.filter((p) => p.canFill).sort((a, b) => Number(b.myReport) - Number(a.myReport)));
    setEveryone(true);
  });
  return { list, everyone, more };
}

function PeoplePicker({ pool, selected, onChange }: {
  pool: ReturnType<typeof usePeople>;
  selected: string[];
  onChange: (ids: string[]) => void;
}) {
  return (
    <div>
      {pool.list.length === 0
        ? <Message>You have no reports to assign this to yet.</Message>
        : <PickList label="Who gets it" selected={selected} onChange={onChange}
            items={pool.list.map((p) => ({ id: p.id, label: p.name, hint: pool.everyone && p.myReport ? "Your report" : undefined }))} />}
      {!pool.everyone && (
        <ActionButton action={pool.more} kind="secondary" size="sm">Show people outside my team</ActionButton>
      )}
    </div>
  );
}

function PlanView({ plan: { preview, notCovered } }: { plan: SharedGoalPreview }) {
  const date = useDates();
  const p = preview.plan;
  const schedule = [
    cadenceOf(p?.cadence)?.label ?? p?.cadence,
    p?.periodCount ? `${p.periodCount} ${p.periodCount === 1 ? "time" : "times"}` : null,
    p?.cycleStart ? `${date(p.cycleStart)}${p.cycleEnd ? ` to ${date(p.cycleEnd)}` : ""}` : null,
  ].filter(Boolean).join(", ");
  return (
    <>
      {schedule && <Section title="Schedule"><p>{schedule}</p></Section>}
      {preview.fields && preview.fields.length > 0 && (
        <Section title="Each time they fill in">
          <ul class="rows">
            {preview.fields.map((f) => (
              <li key={f.id} class="row">
                <div class="row-line">
                  <span class="grow">{f.label}</span>
                  <span class="hint">{KIND_HINT[f.kind as QuickPlanField["kind"]] ?? f.kind}</span>
                </div>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {notCovered && <Message tone="lemon">Not in the plan: {notCovered.join("; ")}</Message>}
    </>
  );
}

function AssignButton({ plan, ids, onAssigned }: {
  plan: SharedGoalPreview;
  ids: string[];
  onAssigned: (a: Assigned) => void;
}) {
  const assign = useAction(async () => {
    const out = await callTool<Assigned>("assign_goal", { title: plan.title, spec: plan.spec, assignee_ids: ids });
    void tellAssistant(`Assigned the shared goal "${out.title}" to ${out.assignedTo.join(", ")}.`);
    onAssigned(out);
  });
  return (
    <ConfirmButton action={assign} disabled={ids.length === 0} confirmLabel="Assign"
      question={`Assign to ${people(ids.length)}? They are notified right away.`}>
      {ids.length === 0 ? "Pick who gets it" : `Assign to ${people(ids.length)}`}
    </ConfirmButton>
  );
}

// Previewing can spend the AI allowance, so an old result is never fetched again by itself.
mountCard<Data>(AssignGoal, { tool: "open_assign_goal", refreshWhenOld: false });
