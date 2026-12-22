/** The frame every guided process shares: progress bar, numbered steps, one open at a time. */

import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import type { ProcessDetail, ProcessId, ProcessResult, ProcessStep, ProcessSummary } from "../../../src/modules/mcp/process-model.js";
import {
  ActionButton, Button, Card, Footer, Header, Message, Row, Rows, Saved,
  callTool, can, useAction, useCard,
} from "../../lib/index.js";

/** What a step's content gets: the process, and a way to move on. */
export interface StepProps {
  process: ProcessDetail;
  /** Read the process again and open the step that is next. */
  next(): Promise<void>;
  /** Read it again and stay on this step. */
  stay(): Promise<void>;
}

/** One dash per step: filled when done, half when skipped. */
export function Progress({ steps }: { steps: readonly ProcessStep[] }) {
  const done = steps.filter((s) => s.state === "done" || s.state === "skipped").length;
  return (
    <div class="dashes" role="img" aria-label={`${done} of ${steps.length} steps done`}>
      {steps.map((s) => <span key={s.id} class={s.state} />)}
    </div>
  );
}

const Mark = ({ step, number }: { step: ProcessStep; number: number }) => (
  <span class={`mark ${step.state}`} aria-hidden="true">
    {step.state === "done" ? (
      <svg class="icon" viewBox="0 0 20 20"><path d="M5 10.5l3.2 3.2 6.8-7.2" /></svg>
    ) : number}
  </span>
);

const SPOKEN = { done: "Done", now: "Now", later: "Not started", skipped: "Skipped" } as const;

function Step({ step, number, open, onToggle, children }: {
  step: ProcessStep;
  number: number;
  open: boolean;
  onToggle: () => void;
  children: ComponentChildren;
}) {
  const id = `step-${step.id}`;
  return (
    <li class={`step-item ${step.state}`}>
      <button type="button" class="step-head" aria-expanded={open} aria-controls={id} onClick={onToggle}>
        <Mark step={step} number={number} />
        <span class="grow">
          <span class="row-title">{step.title}</span>
          <span class="sr-only">. {SPOKEN[step.state]}.</span>
          {(step.note || step.state === "skipped") && <span class="row-sub">{step.note ?? "Skipped for now"}</span>}
        </span>
      </button>
      {open && <div class="step-body" id={id}>{children}</div>}
    </li>
  );
}

export function ProcessCard({ process, onBack, onOpen, onReload, renderStep }: {
  process: ProcessDetail;
  onBack: () => void;
  onOpen: (id: ProcessId) => void;
  onReload: () => Promise<ProcessDetail>;
  renderStep: (step: ProcessStep, props: StepProps) => ComponentChildren;
}) {
  const { canWrite } = useCard();
  const now = (p: ProcessDetail) => p.steps.find((s) => s.state === "now")?.id ?? null;
  // A finished plan keeps its last step open: that is where the user ticks things off.
  const first = (p: ProcessDetail) => now(p) ?? (p.id === "plan" ? "work" : null);
  const [open, setOpen] = useState<string | null>(() => first(process));
  const position = process.steps.findIndex((s) => s.state === "now") + 1;
  const skip = useAction(async (step: string) => {
    await callTool("update_process", { process: process.id, skip: step });
    setOpen(first(await onReload()));
  });
  const props: StepProps = {
    process,
    next: async () => setOpen(first(await onReload())),
    stay: async () => void (await onReload()),
  };
  return (
    <Card>
      <Header title={process.title} onBack={onBack}
        sub={position > 0 ? `Step ${position} of ${process.total}` : "All steps done"} />
      <Progress steps={process.steps} />
      <ol class="steps">
        {process.steps.map((s, i) => (
          <Step key={s.id} step={s} number={i + 1} open={open === s.id} onToggle={() => setOpen(open === s.id ? null : s.id)}>
            {renderStep(s, props)}
            {s.state === "now" && process.id !== "plan" && canWrite && can.callTools() && (
              <button type="button" class="more" disabled={skip.busy} onClick={() => void skip.run(s.id)}>Skip for now</button>
            )}
            {skip.error && <Message tone="peach">{skip.error}</Message>}
          </Step>
        ))}
      </ol>
      {process.notes.map((n) => <Message key={n} tone="lemon">{n}</Message>)}
      {position === 0 && (
        <>
          <Saved title={process.id === "plan" ? "Your plan is finished" : "That's everything here"} />
          {process.then && (
            <Footer>
              <Button onClick={() => onOpen(process.then!.id)}>{`Next: ${process.then.title}`}</Button>
            </Footer>
          )}
        </>
      )}
    </Card>
  );
}

/** The list the user starts from: every process and how far they got. */
export function ProcessList({ heading, processes, onOpen }: {
  heading: ProcessResult["heading"];
  processes: readonly ProcessSummary[];
  onOpen: (id: ProcessId) => Promise<unknown>;
}) {
  const open = useAction(onOpen);
  return (
    <Card>
      <Header title={heading} sub="Pick one. You can stop at any step and come back." />
      <Rows items={processes} render={(p) => (
        <Row key={p.id} title={p.title} sub={p.now ? `${p.done > 0 ? "Next" : "Starts with"}: ${p.now}` : p.about}
          badge={<Count process={p} />} onOpen={() => void open.run(p.id)} />
      )} />
      {open.error && <Message tone="peach">{open.error}</Message>}
    </Card>
  );
}

const Count = ({ process: p }: { process: ProcessSummary }) => (
  <span class={p.now ? "count" : "count t-mint"}>{p.now ? `${p.done} of ${p.total}` : "Done"}</span>
);

/** "Continue", which reads the process again and opens what is next. */
export function Continue({ next, children = "Continue", kind }: {
  next: () => Promise<void>;
  children?: ComponentChildren;
  kind?: "primary" | "secondary";
}) {
  const go = useAction(next);
  return <ActionButton action={{ ...go, done: false }} kind={kind}>{children}</ActionButton>;
}

