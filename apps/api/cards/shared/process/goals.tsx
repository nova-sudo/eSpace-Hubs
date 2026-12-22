/** Add your goals and analyze them: add, check the plan, set up trackers, answer their questions. */

import { useState } from "preact/hooks";
import type { checkGoalPlan } from "../../../src/modules/mcp/analysis.js";
import type { goalListView } from "../../../src/modules/mcp/views.js";
import {
  ActionButton, Badge, Button, Footer, Message, NumberField, Row, Rows, Saved, Section, ToolView,
  askAssistant, callTool, can, tellAssistant, useAction,
} from "../../lib/index.js";
import { FormView, GoalForms, formKey, type FormsResult } from "../form.js";
import { FormList } from "../form-list.js";
import { FROM_ZOHO } from "../../../src/modules/mcp/process-model.js";
import { Continue, type StepProps } from "./frame.js";

const FROM_DOCUMENT =
  "I want to add my goals to eSpace Hubs from a document. Ask me to attach or paste it, show me the objectives, goals and weights you find, and load them with import_goals once I agree. Then open the goals process again.";

export function AddGoals({ process, next }: StepProps) {
  const { goals, objectives } = process.goals!;
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState(0);
  const ask = useAction(() => askAssistant(FROM_DOCUMENT));
  const zoho = useAction(() => askAssistant(FROM_ZOHO));
  if (adding) {
    return (
      <>
        {/* Keyed by the count, so each save brings an empty form. */}
        <ToolView<FormsResult> key={added} tool="open_goal_form">
          {(d) => d.forms.map((f) => (
            <FormView key={formKey(f)} model={f} onSaved={() => setAdded((n) => n + 1)} />
          ))}
        </ToolView>
        {added > 0 && <Saved title={`${added} added`} />}
        <Footer><Continue next={next} kind="secondary">I'm done adding</Continue></Footer>
      </>
    );
  }
  if (goals > 0) {
    return (
      <>
        <p>{`You have ${goals} ${goals === 1 ? "goal" : "goals"} under ${objectives} ${objectives === 1 ? "objective" : "objectives"}.`}</p>
        <Footer>
          <Continue next={next} />
          {can.sendMessage() && <ActionButton kind="secondary" action={zoho} doneLabel="Asked in the chat">Check Zoho for more</ActionButton>}
          <Button kind="secondary" onClick={() => setAdding(true)}>Add another</Button>
        </Footer>
      </>
    );
  }
  return (
    <>
      <p>
        {can.sendMessage()
          ? "The assistant can read them from Zoho in the browser where you're signed in. It asks for access first, only reads, and never needs your password."
          : "Add them one by one, or ask the assistant to load them from Zoho or a document."}
      </p>
      <Footer>
        {can.sendMessage() && <ActionButton action={zoho} doneLabel="Asked in the chat">Get them from Zoho</ActionButton>}
        {can.sendMessage() && <ActionButton kind="secondary" action={ask} doneLabel="Asked in the chat">Use my document</ActionButton>}
        <Button kind={can.sendMessage() ? "secondary" : "primary"} onClick={() => setAdding(true)}>Add one by one</Button>
      </Footer>
    </>
  );
}

type Plan = ReturnType<typeof checkGoalPlan>;
type Tree = ReturnType<typeof goalListView>;

/** Weights and dates. A missing tracker is the next step's business. */
export function ReviewPlan({ next, stay }: StepProps) {
  return (
    <ToolView<Plan> tool="check_goal_plan">
      {(plan, reload) => {
        const issues = plan.issues.filter((i) => i.kind !== "tracker");
        const weights = issues.find((i) => i.kind === "weights");
        const byGoal = new Map<string, { title: string; issues: Plan["issues"] }>();
        for (const i of issues) {
          if (i.kind === "weights" || !i.goalId) continue;
          const g = byGoal.get(i.goalId) ?? { title: i.title ?? "", issues: [] };
          g.issues.push(i);
          byGoal.set(i.goalId, g);
        }
        const again = () => {
          reload();
          void stay().catch(() => {});
        };
        if (issues.length === 0) return <><Message tone="mint">Weights and dates all check out.</Message><Footer><Continue next={next} /></Footer></>;
        return (
          <>
            {weights && (
              <ToolView<Tree> tool="list_goals" args={{ include_shared: false }}>
                {(tree) => <Weights tree={tree} objectiveId={weights.goalId} onSaved={again} />}
              </ToolView>
            )}
            {byGoal.size > 0 && (
              <Rows items={[...byGoal]} render={([id, g]) => (
                <Row key={id} title={g.title} sub={g.issues.map((i) => i.issue).join(" ")}
                  badge={g.issues.some((i) => i.severity === "fix") && <Badge tone="peach">Fix</Badge>}
                  detail={
                    <ToolView<FormsResult> tool="open_goal_form" args={{ goal_id: id }}>
                      {(d) => d.forms.map((f) => <FormView key={formKey(f)} model={f} heading={false} onSaved={again} />)}
                    </ToolView>
                  } />
              )} />
            )}
            {/* What is left would help, but nothing is wrong. */}
            {issues.every((i) => i.severity === "tip") && <Footer><Continue next={next} /></Footer>}
          </>
        );
      }}
    </ToolView>
  );
}

const sum = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) * 100) / 100;

/** The weights that must add up to 100: the goals of one objective, or (null) the objectives themselves. */
function Weights({ tree, objectiveId, onSaved }: { tree: Tree; objectiveId: string | null; onSaved: () => void }) {
  const objective = tree.objectives.find((o) => o.id === objectiveId);
  return objective
    ? <WeightGroup key={objective.id} name={objective.title} items={objective.goals} onSaved={onSaved} />
    : <WeightGroup key="plan" name="your objectives" items={tree.objectives} onSaved={onSaved} />;
}

/** Side by side with their total, saved together. */
function WeightGroup({ name, items, onSaved }: {
  name: string;
  items: ReadonlyArray<{ id: string; title: string; weightage: number }>;
  onSaved: () => void;
}) {
  const [values, setValues] = useState<Record<string, number>>(() => Object.fromEntries(items.map((i) => [i.id, i.weightage])));
  const total = sum(Object.values(values));
  const save = useAction(async () => {
    const changed = items.filter((i) => values[i.id] !== i.weightage);
    for (const i of changed) await callTool("update_goal", { goal_id: i.id, weightage: values[i.id] });
    void tellAssistant(`Changed weights in "${name}": ${changed.map((i) => `${i.title} ${values[i.id]}%`).join(", ")}.`);
    onSaved();
  });
  return (
    <Section title={`Weights: ${name}`} right={<span class="total">{`${total} of 100`}</span>}>
      <div class="form">{items.map((i) => (
        <NumberField key={i.id} label={i.title} value={values[i.id]!} min={0} max={100} step={5} unit="%"
          onChange={(v) => setValues((s) => ({ ...s, [i.id]: v ?? 0 }))} />
      ))}</div>
      <Footer>
        <ActionButton action={{ ...save, done: false }} disabled={total !== 100}>
          {total === 100 ? "Save weights" : total < 100 ? `${sum([100, -total])}% left to give` : `${sum([total, -100])}% too much`}
        </ActionButton>
      </Footer>
    </Section>
  );
}

export function SetUpTrackers({ next }: StepProps) {
  const [saved, setSaved] = useState(false);
  return (
    <ToolView<FormsResult> tool="open_tracker_setup">
      {(d) => d.forms.length === 0
        ? <><p>Every goal has a tracker.</p><Footer><Continue next={next} /></Footer></>
        : (
          <>
            <p class="sub">The analyst suggests how to measure each goal, and a development plan is read from its document. You see every tracker before it is saved.</p>
            <FormList forms={d.forms} onSaved={() => setSaved(true)} />
            {saved && <Footer><Continue next={next} /></Footer>}
          </>
        )}
    </ToolView>
  );
}

export function AnswerQuestions({ process, next }: StepProps) {
  const ids = process.goals!.questions;
  if (ids.length === 0) return <><p>No tracker has a question for you.</p><Footer><Continue next={next} /></Footer></>;
  // One at a time: answering reads the process again, which drops it from the list.
  return (
    <>
      {ids.length > 1 && <p class="sub">{`${ids.length} goals have questions. Here is the first.`}</p>}
      <GoalForms key={ids[0]} goalId={ids[0]!} only="context" heading onSaved={() => void next()} />
    </>
  );
}
