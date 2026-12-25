"use client";

/**
 * Make or change the plan: choose a tier for each goal, then edit the
 * drafted actions. Nothing is stored until Save.
 */

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui";
import { ChooseTargets } from "./choose-targets";
import { EditActions, titleFieldId } from "./edit-actions";
import { Notice } from "./notice";
import { applyDraft, dayOf, editorGoals, goalsToDraft, planPayload, startChoices, targetRows, titleError } from "./plan-editor";
import { draftPlan, latestVersion, savePlan } from "./use-completion-plan";
import { useLeaveGuard } from "./use-leave-guard";

export function PlanEditor({ page, onDirty, onSaved, onLatest, onCancel }) {
  const [goals, setGoals] = useState(() => editorGoals(page.goals));
  const [choices, setChoices] = useState(() => startChoices(page.goals));
  const [step, setStep] = useState(page.goals.length > 0 ? "actions" : "targets");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [showErrors, setShowErrors] = useState(false);
  const headingRef = useRef(null);
  const messageRef = useRef(null);

  const [start] = useState(() => JSON.stringify([planPayload(goals), page.goals.map((g) => g.goalId)]));
  const [startTiers] = useState(() => page.goals);
  const dirty =
    JSON.stringify([planPayload(goals), goals.map((g) => g.goalId)]) !== start ||
    targetsChanged(choices, startTiers);
  const { ask, dialog } = useLeaveGuard(dirty);
  useEffect(() => onDirty(dirty), [dirty, onDirty]);
  // The button that was pressed is gone after a switch, and so is "Change
  // plan" on opening. A page that starts in the editor keeps its focus.
  const moved = useRef(Boolean(onCancel));
  useEffect(() => {
    if (moved.current) headingRef.current?.focus();
  }, [step]);
  useEffect(() => {
    if (error) messageRef.current?.focus();
  }, [error]);

  const goTo = (next) => {
    moved.current = true;
    setStep(next);
    setError(null);
  };

  const draft = async () => {
    const wanted = goalsToDraft(choices, goals);
    let drafted = [];
    if (wanted.length > 0) {
      setBusy(true);
      setError(null);
      const r = await draftPlan(wanted);
      setBusy(false);
      if (!r.ok) {
        setError(r.error);
        return;
      }
      drafted = r.data.goals;
    }
    setGoals(applyDraft(choices, goals, drafted));
    goTo("actions");
  };

  const save = async ({ overLatest = false } = {}) => {
    const wrong = goals.flatMap((g) => g.actions).find((a) => titleError(a.title));
    if (wrong) {
      setShowErrors(true);
      document.getElementById(titleFieldId(wrong.key))?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    const base = overLatest ? await latestVersion() : { ok: true, data: page.version };
    const r = base.ok ? await savePlan(planPayload(goals), base.data) : base;
    setBusy(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    toast.success("Plan saved");
    onSaved(r.data);
  };

  const anyChosen = Object.values(choices).some(Boolean);
  const anyActions = goals.some((g) => g.actions.length > 0);
  const choosing = step === "targets";
  const cancel = onCancel ? <Button type="button" variant="soft" onClick={() => ask(onCancel)}>Cancel</Button> : null;

  return (
    <>
      <div data-fly="">
        <h2 ref={headingRef} tabIndex={-1} className="text-[18px] font-bold tracking-[-0.01em] outline-none">
          {choosing ? "Choose a tier for each goal" : "Edit the actions"}
        </h2>
        <p className="mt-1 text-[13px] leading-[1.5] text-muted-fg">
          {choosing
            ? "You get a first list of actions to edit. A goal you leave out won't be in the plan."
            : "These are a starting point. Reword them, move the dates, add your own. A date is optional."}
        </p>
      </div>
      <fieldset disabled={busy} className="flex min-w-0 flex-col gap-4">
        <legend className="sr-only">{choosing ? "Tiers" : "Actions"}</legend>
        {choosing ? (
          <div className="grid gap-4 lg:grid-cols-2">
            <ChooseTargets rows={targetRows(page)} choices={choices} onChoose={(id, tier) => setChoices((c) => ({ ...c, [id]: tier }))} />
          </div>
        ) : (
          <div className="grid items-start gap-4 xl:grid-cols-2">
            <EditActions goals={goals} onChange={setGoals} showErrors={showErrors} today={dayOf()} />
          </div>
        )}
        {error ? (
          <div ref={messageRef} tabIndex={-1} role="alert" className="outline-none">
            {error.code === "plan_changed" ? (
              <Notice>
                <span className="max-w-[560px]">
                  Your plan was changed somewhere else since you opened it. Nothing was saved, and what you typed is still here.
                  Loading the latest version replaces what you typed. Saving yours replaces the other changes, except ticks.
                </span>
                <span className="flex flex-wrap gap-2">
                  <Button type="button" variant="soft" size="sm" onClick={onLatest}>Load the latest</Button>
                  <Button type="button" variant="soft" size="sm" onClick={() => save({ overLatest: true })}>Save mine</Button>
                </span>
              </Notice>
            ) : (
              <p className="text-[13px] font-semibold text-peach-text">
                {choosing ? "Couldn't draft the actions." : "Couldn't save. Your changes are still here."} {error.message}
              </p>
            )}
          </div>
        ) : null}
        {choosing ? (
          <Actions reason={anyChosen ? null : "Choose a tier for at least one goal."}>
            <Button type="button" disabled={busy || !anyChosen} onClick={draft}>
              {busy ? "Drafting…" : goals.length > 0 ? "Update the actions" : "Draft my plan"}
            </Button>
            {cancel}
          </Actions>
        ) : (
          <Actions reason={anyActions ? null : "Add at least one action to save."}>
            <Button type="button" disabled={busy || !anyActions} onClick={() => save()}>{busy ? "Saving…" : "Save plan"}</Button>
            <Button type="button" variant="soft" onClick={() => goTo("targets")}>Change tiers</Button>
            {cancel}
          </Actions>
        )}
      </fieldset>
      {dialog}
    </>
  );
}

const targetsChanged = (choices, goals) => {
  const was = startChoices(goals);
  return [...new Set([...Object.keys(was), ...Object.keys(choices)])].some((id) => (was[id] ?? null) !== (choices[id] ?? null));
};

/** In reach however long the list is. It starts beside the agent's logo, which holds the window's bottom-left corner. */
function Actions({ reason, children }) {
  return (
    <div className="sticky bottom-3 z-10 ml-[84px] flex flex-wrap items-center gap-x-3 gap-y-2 self-start rounded-[20px] bg-card px-4 py-3 shadow-[var(--shadow-float)] ring-1 ring-line">
      {children}
      {reason ? <span className="text-[13px] text-muted-fg">{reason}</span> : null}
    </div>
  );
}
