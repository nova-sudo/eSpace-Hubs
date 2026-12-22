"use client";

/**
 * /[hub]/plan — the Goal Completion Plan: what is left to reach the tier
 * the user wants on each goal. The same plan the chat edits.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Button, Card, Loading, PageContainer, PageHeader } from "@/components/ui";
import { useHubLink } from "@/features/hubs";
import { NeedsLevels } from "./needs-levels";
import { Notice } from "./notice";
import { PlanChecklist } from "./plan-checklist-view";
import { PlanEditor } from "./plan-editor-view";
import { needsLevels, planCounts, planView } from "./plan-view";
import { useCompletionPlan } from "./use-completion-plan";
import { usePlanTicks } from "./use-plan-ticks";

export function CompletionPlanPage() {
  const { data, error, refreshing, reload, show, ticked } = useCompletionPlan();
  // What unsaved edits started from, so a change made elsewhere can't replace them.
  const [held, setHeld] = useState(null);
  const [changing, setChanging] = useState(false);
  const page = held ?? data;
  const view = planView({ data: page, error });
  const editing = view === "targets" || view === "draft" || (view === "checklist" && changing);
  const changeRef = useRef(null);
  const closed = useRef(false);
  const shown = useRef(page);
  shown.current = page;
  const onDirty = useCallback((dirty) => setHeld(dirty ? shown.current : null), []);
  const stop = () => {
    setHeld(null);
    setChanging(false);
    closed.current = true;
  };
  // The editor's buttons are gone once it closes: move on to "Change plan".
  useEffect(() => {
    if (editing || !closed.current) return;
    closed.current = false;
    changeRef.current?.focus();
  }, [editing]);
  const ticks = usePlanTicks({ goals: page?.goals ?? [], onTicked: ticked, reload });
  const { done, total } = planCounts(ticks.goals);
  return (
    <PageContainer>
      <PageHeader
        crumb="Goals"
        title="Completion plan."
        subtitle="What is left to do, and by when, to reach the tier you want on each goal. Only you can see it."
        right={view === "checklist" && !editing ? (
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-[14.5px] font-bold tabular-nums text-fg">{done} of {total} done</span>
            <Button ref={changeRef} variant="soft" size="sm" disabled={ticks.saving} onClick={() => setChanging(true)}>Change plan</Button>
          </div>
        ) : null}
      />
      {data && error ? (
        <Notice role="status" className="mb-4">
          <span>Couldn&apos;t check for changes, so this may be out of date.</span>
          <Button variant="soft" size="sm" disabled={refreshing} onClick={reload}>Try again</Button>
        </Notice>
      ) : null}
      <div className="flex flex-col gap-4">
        {view === "draft" ? <Notice role="status">This is a draft from the chat. Save it to make it your plan.</Notice> : null}
        {editing ? (
          <PlanEditor
            key={page.version ?? "none"}
            page={page}
            onDirty={onDirty}
            onSaved={(saved) => {
              show(saved);
              stop();
            }}
            onLatest={async () => {
              await reload();
              setHeld(null);
            }}
            onCancel={view === "checklist" ? stop : null}
          />
        ) : view === "checklist" ? (
          <PlanChecklist goals={ticks.goals} onTick={ticks.tick} />
        ) : (
          <PlanBody view={view} error={error} refreshing={refreshing} reload={reload} />
        )}
        {data ? <NeedsLevels goals={needsLevels(data)} /> : null}
      </div>
    </PageContainer>
  );
}

function PlanBody({ view, error, refreshing, reload }) {
  const link = useHubLink();
  switch (view) {
    case "loading":
      return <Card><Loading label="Loading your plan" /></Card>;
    case "error":
      return (
        <Empty role="alert" title="Couldn't load your plan" action={<Button variant="soft" size="sm" disabled={refreshing} onClick={reload}>{refreshing ? "Trying…" : "Try again"}</Button>}>
          {error?.message || "Something went wrong."}
        </Empty>
      );
    case "no-goals":
      return (
        <Empty title="No goals yet" action={<Button as={Link} href={link("/settings?tab=goals")} variant="ink" size="sm">Add or import goals</Button>}>
          A plan is made from your goals. Add them first, then come back.
        </Empty>
      );
    case "needs-levels":
      return (
        <Empty title="No goal can be planned yet">
          A plan aims for a tier, and these goals don&apos;t say what each tier takes. Set up a tracker with levels for at least one.
        </Empty>
      );
    default:
      return (
        <Empty title="Nothing left to aim for">
          Every goal is already at the highest tier its tracker describes.
        </Empty>
      );
  }
}

function Empty({ title, children, action, role }) {
  return (
    <Card padding={24} role={role} className="flex flex-col items-center gap-3 text-center">
      <h2 className="text-[15px] font-bold text-fg">{title}</h2>
      <p className="max-w-[420px] text-[13px] leading-[1.5] text-muted-fg">{children}</p>
      {action}
    </Card>
  );
}
