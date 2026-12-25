"use client";

/**
 * /[hub]/plan — the Goal Completion Plan: what is left to reach the tier
 * the user wants on each goal. The same plan the chat edits.
 */

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { Badge, Button, Card, PageContainer, PageLoading, useArrangement, useBlocksKeep, useFlyIn, useOffersArrangement, usePageStatus } from "@/components/ui";
import { useHubLink } from "@/features/hubs";
import { dropMove, getArrangement, isShowing, revealPage, setMovedFrom } from "@/lib/arrangement";
import { findAction, withMove } from "./move-action";
import { getHideDone, setHideDone, subscribeHideDone } from "./hide-done-store";
import { NeedsLevels } from "./needs-levels";
import { Notice } from "./notice";
import { PlanEditor } from "./plan-editor-view";
import { dayOf } from "./plan-editor";
import { timelineSummary } from "./plan-timeline";
import { DONE_TOGGLE, PlanTimeline } from "./plan-timeline-view";
import { needsLevels, planView } from "./plan-view";
import { useCompletionPlan } from "./use-completion-plan";
import { goalDue, useGoal } from "./use-goal";
import { usePlanTicks } from "./use-plan-ticks";

const TITLE = "Your plan to close the cycle";

export function CompletionPlanPage() {
  const { data, error, refreshing, reload, show, ticked } = useCompletionPlan();
  // What unsaved edits started from, so a change made elsewhere can't replace them.
  const [held, setHeld] = useState(null);
  const [changing, setChanging] = useState(false);
  const hideDone = useSyncExternalStore(subscribeHideDone, getHideDone, () => false);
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
  // A move the agent suggested, brought along by "Open in Plan".
  const arrangement = useArrangement();
  const { suggestion } = arrangement;
  const found = findAction(ticks.goals, suggestion?.actionId);
  const moving = found?.action;
  const lastDay = goalDue(useGoal(found?.goal.goalId).goal);
  const move = moving && !moving.done ? suggestion : null;
  const movingFrom = moving ? (moving.due ?? null) : undefined;
  useEffect(() => {
    if (move && move.from === undefined) setMovedFrom(movingFrom);
  }, [move, movingFrom]);
  // The timeline folds around an answer; with the editor open there is none.
  useOffersArrangement(view === "checklist" && !editing);
  // Saving the move would make these edits out of date.
  useBlocksKeep(held ? "Save or cancel your changes first" : null);
  const change = () => {
    if (isShowing(getArrangement())) revealPage();
    setChanging(true);
  };
  const tick = (id, done) => {
    if (move?.actionId === id) dropMove();
    ticks.tick(id, done);
  };
  const setDate = (id, from, to) => {
    if (move?.actionId === id) dropMove();
    ticks.setDate(id, from, to);
  };
  const flyRef = useFlyIn(view !== "loading", view === "error" ? "error" : "plan");
  if (view === "loading") {
    return (
      <PageContainer>
        <PageLoading title={TITLE} label="Loading your plan" />
      </PageContainer>
    );
  }
  const working = view === "checklist" && !editing;
  const left = timelineSummary(ticks.goals, dayOf());
  return (
    // The agent's logo sits in the bottom-left corner: nothing may end under it.
    <PageContainer className="pb-[130px]">
      <div ref={flyRef}>
        <header className="mb-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div data-fly="" className="min-w-0">
            <h1 className="text-[28px] font-extrabold leading-[1.15] tracking-[-0.03em]">{TITLE}</h1>
            <p className="mt-1 max-w-[70ch] text-[13.5px] leading-[1.5] text-muted-fg">
              What is left to do, and by when, to reach the tier you want on each goal. Only you can see it.
            </p>
          </div>
          {working ? (
            <div className="flex flex-wrap items-center gap-2">
              <Counters left={left} />
              {left.done > 0 ? (
                <Button id={DONE_TOGGLE} variant="ghost" size="lg" onClick={() => setHideDone(!hideDone)}>
                  {hideDone ? `Show done (${left.done})` : "Hide done"}
                </Button>
              ) : null}
              <Button ref={changeRef} size="lg" disabled={ticks.saving} onClick={change}>Change plan</Button>
            </div>
          ) : null}
        </header>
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
            <PlanTimeline
              goals={withMove(ticks.goals, move)}
              arrangement={arrangement}
              move={move}
              ghost={move ? { id: moving.id, title: moving.title, due: movingFrom } : null}
              late={Boolean(move && lastDay && move.to > lastDay)}
              hideDone={hideDone}
              onTick={tick}
              onDate={setDate}
              savingDate={ticks.savingDate}
            />
          ) : view === "error" ? (
            <PlanError error={error} refreshing={refreshing} reload={reload} />
          ) : (
            <PlanBody view={view} />
          )}
          {data ? <NeedsLevels goals={needsLevels(data)} /> : null}
        </div>
      </div>
    </PageContainer>
  );
}

/** What is left, by when. */
function Counters({ left }) {
  const shown = [
    ["late", "late", "peach"],
    ["week", "this week", "lemon"],
    ["later", "later", "sky"],
    ["none", "with no date", "neutral"],
  ].filter(([key]) => left[key] > 0);
  if (shown.length === 0) return null;
  return (
    <ul aria-label="Left to do" className="mr-1 flex flex-wrap gap-1.5">
      {shown.map(([key, label, tone]) => (
        <li key={key}><Badge tone={tone} className={tone === "neutral" ? "bg-card tabular-nums" : "tabular-nums"}>{left[key]} {label}</Badge></li>
      ))}
    </ul>
  );
}

/** Its own component, so the agent's logo shows the failure only while this is on screen. */
function PlanError({ error, refreshing, reload }) {
  usePageStatus("error");
  return (
    <Empty role="alert" title="Couldn't load your plan" action={<Button variant="soft" size="lg" disabled={refreshing} onClick={reload}>{refreshing ? "Trying…" : "Try again"}</Button>}>
      {error?.message || "Something went wrong."}
    </Empty>
  );
}

function PlanBody({ view }) {
  const link = useHubLink();
  switch (view) {
    case "no-goals":
      return (
        <Empty title="No goals yet" action={<Button as={Link} href={link("/settings?tab=goals")} variant="ink" size="lg">Add or import goals</Button>}>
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

/** The page has nothing to work on: one card in the middle of it. */
function Empty({ title, children, action, role }) {
  return (
    <div className="grid min-h-[min(52vh,520px)] place-items-center">
      <Card data-fly="" padding={28} role={role} className="flex w-full max-w-[520px] flex-col items-center gap-2 text-center">
        <h2 className={role === "alert" ? "text-[18px] font-bold tracking-[-0.01em] text-peach-text" : "text-[18px] font-bold tracking-[-0.01em]"}>{title}</h2>
        <p className="max-w-[440px] break-words text-[13.5px] leading-[1.55] text-muted-fg">{children}</p>
        {action ? <div className="mt-2">{action}</div> : null}
      </Card>
    </div>
  );
}
