/** Prepare your evidence: log what is owed, pick work, match it to goals, say what it achieved. */

import { useState } from "preact/hooks";
import {
  ActionButton, Choice, Footer, Message, Section, Select, TextArea, ToolView,
  askAssistant, callTool, can, tellAssistant, useAction, useDates,
} from "../../lib/index.js";
import { EvidencePicker, type PickerData } from "../evidence-picker.js";
import type { FormsResult } from "../form.js";
import { FormList } from "../form-list.js";
import { Continue, type StepProps } from "./frame.js";

export function LogOwed({ next }: StepProps) {
  const [saved, setSaved] = useState(false);
  return (
    <ToolView<FormsResult> tool="open_check_in">
      {(d) => (
        <>
          {d.forms.length > 0 ? <FormList forms={d.forms} onSaved={() => setSaved(true)} /> : <p>Nothing is owed right now.</p>}
          {(saved || d.forms.length === 0) && <Footer><Continue next={next} /></Footer>}
        </>
      )}
    </ToolView>
  );
}

const RANGES = [
  { value: 30, label: "30 days" },
  { value: 90, label: "3 months" },
  { value: 365, label: "A year" },
];

export function PickWork({ process, next }: StepProps) {
  const [days, setDays] = useState(90);
  const starred = process.evidence!.items.length;
  return (
    <>
      <Choice label="Pull requests you merged in the last" options={RANGES} value={days} onChange={setDays} />
      <ToolView<PickerData> tool="open_evidence_picker" args={{ days }}>
        {(d) => <EvidencePicker key={days} data={d} notes={false} onStarred={() => void next()} />}
      </ToolView>
      {starred > 0 && <Footer><Continue next={next} kind="secondary">{`Continue with the ${starred} you starred`}</Continue></Footer>}
    </>
  );
}

const NO_GOAL = "-";
const MATCH_FOR_ME =
  "Match my starred eSpace Hubs evidence to the goals it supports. Read list_evidence and list_goals, show me the matches in a short table, and save them with link_evidence once I agree. Then open the evidence process again.";
const DRAFT_FOR_ME =
  "Draft a one-line impact note for each piece of my starred eSpace Hubs evidence that has none: what it changed and for whom. Ask me when you can't tell. Save them with link_evidence once I agree, then open the evidence process again.";

export function MatchGoals({ process, next }: StepProps) {
  const { items, goals } = process.evidence!;
  const date = useDates();
  const [picks, setPicks] = useState<Record<string, string>>({});
  const open = items.filter((i) => i.goalIds === undefined);
  const chosen = open.filter((i) => picks[i.id] !== undefined);
  const save = useAction(async () => {
    await callTool("link_evidence", {
      items: chosen.map((i) => ({ id: i.id, goal_ids: picks[i.id] === NO_GOAL ? [] : [picks[i.id]] })),
    });
    void tellAssistant(`Matched ${chosen.length} pieces of evidence to goals.`);
    await next();
  });
  const ask = useAction(() => askAssistant(MATCH_FOR_ME));
  if (open.length === 0) return <><p>Everything you starred is matched.</p><Footer><Continue next={next} /></Footer></>;
  const options = [...goals.map((g) => ({ value: g.id, label: g.title })), { value: NO_GOAL, label: "None of my goals" }];
  return (
    <>
      <p class="sub">Which goal does each one support?</p>
      {open.slice(0, MAX_AT_ONCE).map((i) => (
        <Select key={i.id} label={i.title || i.ref} hint={[i.ref, date(i.date)].filter(Boolean).join(" · ")} placeholder="Choose a goal"
          options={options} value={picks[i.id] ?? null} onChange={(v) => setPicks((p) => ({ ...p, [i.id]: v }))} />
      ))}
      {open.length > MAX_AT_ONCE && <p class="sub">{`${open.length - MAX_AT_ONCE} more after these.`}</p>}
      <Footer>
        <ActionButton action={{ ...save, done: false }} disabled={chosen.length === 0}>
          {chosen.length > 0 ? `Save ${chosen.length}` : "Save"}
        </ActionButton>
        {can.sendMessage() && <ActionButton action={ask} kind="secondary" doneLabel="Asked in the chat">Match them for me</ActionButton>}
      </Footer>
    </>
  );
}

const MAX_AT_ONCE = 6;

export function SayImpact({ process, next }: StepProps) {
  const { items, goals } = process.evidence!;
  const [notes, setNotes] = useState<Record<string, string>>({});
  const open = items.filter((i) => !i.impact.trim());
  const written = open.filter((i) => notes[i.id]?.trim());
  const save = useAction(async () => {
    await callTool("link_evidence", { items: written.map((i) => ({ id: i.id, impact: notes[i.id]!.trim() })) });
    void tellAssistant(`Wrote impact notes on ${written.map((i) => i.ref).join(", ")}.`);
    await next();
  });
  const ask = useAction(() => askAssistant(DRAFT_FOR_ME));
  const covered = new Set(items.flatMap((i) => i.goalIds ?? []));
  const bare = goals.filter((g) => !covered.has(g.id));
  return (
    <>
      {open.length === 0 && <p>Every piece says what it achieved.</p>}
      {open.length > 0 && (
        <>
          <p class="sub">One line each: what changed because of it?</p>
          {open.slice(0, MAX_AT_ONCE).map((i) => (
            <TextArea key={i.id} label={i.title || i.ref} rows={2} maxLength={4000} placeholder="Cut build time from 12 to 5 minutes"
              value={notes[i.id] ?? ""} onChange={(v) => setNotes((n) => ({ ...n, [i.id]: v }))} />
          ))}
          {open.length > MAX_AT_ONCE && <p class="sub">{`${open.length - MAX_AT_ONCE} more after these.`}</p>}
          <Footer>
            <ActionButton action={{ ...save, done: false }} disabled={written.length === 0}>Save</ActionButton>
            {can.sendMessage() && <ActionButton action={ask} kind="secondary" doneLabel="Asked in the chat">Draft them for me</ActionButton>}
          </Footer>
        </>
      )}
      {bare.length > 0 && (
        <Section title="Goals with no evidence yet">
          <Message>{bare.map((g) => g.title).join(", ")}</Message>
        </Section>
      )}
    </>
  );
}
