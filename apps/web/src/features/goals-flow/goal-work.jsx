"use client";

/**
 * The goal page's right column: the real forms. Every period still owed is
 * open at once, oldest first, each one the app's own period form; under them
 * the goal's own widget, which fills the current period and carries every
 * tracker action (setup, plan, GitHub, delegate, re-analyze, …).
 */

import { useState } from "react";
import { Sparkles } from "lucide-react";
import { Badge, Button, Card, Label } from "@/components/ui";
import { GithubIssueChip, findLink, syncGithubLinks, useGithubLinks } from "@/features/github-links";
import * as goalWidgets from "@/features/goal-widgets";
import { partlyWords, periodWords } from "@/features/goal-inputs";
import { toFillLine, windowDates } from "./goal-copy";
import { STACK_PAGE, openPeriods, periodStateLabel } from "./period-stack";

/**
 * One past window's form, exactly as the cadence stepper opens it. Read by
 * name, at render time: goal-widgets exports it separately from this page
 * (and sits in an import cycle with the analyst), and without it the widget's
 * own stepper still opens every window.
 */
export const periodForm = () => Reflect.get(goalWidgets, "PeriodForm") || null;

export const CURRENT_ID = "goal-current";
export const HEADING_ID = "goal-work-heading";
export const periodId = (key) => `goal-period-${key}`;

const PANEL = "outline-none scroll-mt-[88px] rounded-[16px] bg-card-alt p-4 sm:p-5";

export function GoalWork({ item, ready, fillable, kept, onDone, onClassify }) {
  const { goal, spec, status, invalidSpec } = item;
  const [limit, setLimit] = useState(STACK_PAGE);
  if (!spec) return <NoTracker invalid={invalidSpec} onClassify={onClassify} />;

  const { cyc, partly } = status;
  const PeriodForm = fillable ? periodForm() : null;
  const open = PeriodForm && cyc ? openPeriods(cyc.windows, kept, cyc.currentIndex) : [];
  const current = cyc?.windows?.[cyc.currentIndex] || null;
  const one = periodWords(cyc?.cadence)[0];
  const { GoalWidget } = goalWidgets;
  const stateOf = (w) => {
    const words = partly?.has(w.key) ? partlyWords(partly.get(w.key)) : periodStateLabel(w.state);
    return words[0].toUpperCase() + words.slice(1);
  };

  return (
    <>
      {cyc && ready ? (
        <div data-fly className="flex flex-wrap items-center justify-between gap-2">
          {/* Focus lands here once a period is saved. */}
          <h2 id={HEADING_ID} tabIndex={-1} className="text-[17px] font-extrabold tracking-[-0.02em] text-fg outline-none">
            {toFillLine(cyc, { partly, target: status.target })}
            {status.logged?.owed > 1 ? ", oldest first" : ""}
          </h2>
          {status.logged?.due > 0 ? (
            <Badge tone={status.logged.owed > 0 ? "peach" : partly?.size > 0 ? "lemon" : "mint"}>
              {status.logged.done} of {status.logged.due} logged{partly?.size > 0 ? `, ${partly.size} not complete` : ""}
            </Badge>
          ) : null}
        </div>
      ) : null}

      {open.slice(0, limit).map(({ window, index }) => (
        <section key={window.key} id={periodId(window.key)} tabIndex={-1} data-fly className={PANEL} aria-label={`${window.label}, ${stateOf(window)}`}>
          <div className="mb-3 flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <Badge tone={window.state === "owed" ? "peach" : partly?.has(window.key) ? "lemon" : window.state === "filled" ? "mint" : "neutral"}>
              {stateOf(window)}
            </Badge>
            <span className={window.state === "owed" ? "text-[12.5px] font-bold text-peach-text" : "text-[12.5px] font-semibold text-muted-fg"}>
              {window.label}
              {window.state === "owed" ? ", overdue" : ""}, {windowDates(window)}
            </span>
            {spec.composed ? <PeriodIssue goalId={goal.id} index={index} /> : null}
          </div>
          <PeriodForm spec={spec} periodKey={window.key} onDone={() => onDone(window.key)} />
        </section>
      ))}
      {open.length > limit ? (
        <Button variant="soft" size="lg" className="w-full" onClick={() => setLimit((n) => n + STACK_PAGE)}>
          Show {Math.min(STACK_PAGE, open.length - limit)} more of {open.length} open {periodWords(cyc.cadence)[1]}
        </Button>
      ) : null}

      <section id={CURRENT_ID} tabIndex={-1} data-fly className={PANEL}>
        {current && ready ? (
          <div className="mb-3 flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <Badge tone="ink">This {one}</Badge>
            <Label>
              {current.label}, {windowDates(current)}
            </Label>
          </div>
        ) : null}
        {/* `bare`: the page already names the goal. The cycle grid beside it
            replaces the widget's own, but only when it can open the forms. */}
        <GoalWidget spec={spec} goal={goal} bare controlsOverride={PeriodForm && cyc ? { hideStepper: true } : null} />
      </section>
    </>
  );
}

/** The GitHub issue of one plan period; nothing for a plan never published. */
function PeriodIssue({ goalId, index }) {
  const { links } = useGithubLinks(goalId);
  if (links.length === 0) return null;
  return (
    <GithubIssueChip
      link={findLink(links, index)}
      onSync={() => syncGithubLinks(goalId, { force: true })}
      className="ml-auto min-w-0"
    />
  );
}

function NoTracker({ invalid, onClassify }) {
  return (
    <Card padding={24} className="flex flex-col items-start gap-3 bg-card-alt" data-fly>
      <h2 className="text-[15px] font-bold text-fg">
        {invalid ? "Tracker data is invalid" : "This goal has no tracker yet"}
      </h2>
      <p className="text-[13px] leading-[1.5] text-muted-fg">
        {invalid
          ? "This goal has a saved tracker that no longer passes validation (its shape predates a change), so it can't be shown. Re-analyze the goal to rebuild it."
          : "Set up a tracker and the analyst picks its type, the cadence and the achievement levels it should be graded against."}
      </p>
      <Button variant="tint" tone="lav" size="sm" onClick={onClassify}>
        <Sparkles size={13} />
        {invalid ? "Re-analyze this goal" : "Set up tracker"}
      </Button>
    </Card>
  );
}
