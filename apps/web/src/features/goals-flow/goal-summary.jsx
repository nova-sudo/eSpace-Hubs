"use client";

/** The goal page's left column: what the goal is, where it stands, its cycle. */

import { Badge, Button, Label, LivingLogo } from "@/components/ui";
import { AssignedBadge } from "@/features/assigned-goals";
import { GoalTierBadge, GoalTierLadder } from "@/features/goal-tiers";
import { readinessHint, readinessShortLabel } from "@/features/goal-widgets";
import { isAssignedGoalId } from "@espace-devhub/shared/goal-specs";
import { humanizeKind } from "./flow-row-meta";
import { GoalChart } from "./goal-chart";
import { goalTitle, measuredLine, noticedLines, standsLine, weightLine } from "./goal-copy";
import { GoalWindows } from "./goal-windows";

function Block({ label, children }) {
  return (
    <section data-fly className="rounded-[16px] bg-card-alt px-4.5 py-4">
      {label ? <Label className="mb-1.5 block">{label}</Label> : null}
      {children}
    </section>
  );
}

export function GoalSummary({ item, objective, cadence, readiness, snapshots, fillable, openKeys, onPickWindow, onAsk }) {
  const { goal, spec, status, invalidSpec, reading } = item;
  const ready = readiness === "ready";
  const notReady = !ready && !!spec;
  const shared = isAssignedGoalId(goal.id);
  const kind = [spec ? humanizeKind(spec.widget) : null, cadence].filter(Boolean).join(" · ");
  const weight = weightLine(goal);

  return (
    <>
      <header data-fly className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {notReady ? (
            <Badge tone={["needs-context", "pending-approval", "changes-requested"].includes(readiness) ? "lemon" : "neutral"}>
              {readinessShortLabel(readiness) || "Not ready"}
            </Badge>
          ) : (
            <Badge tone={invalidSpec ? "peach" : status.tone} title={status.description}>
              {invalidSpec ? "Tracker data invalid" : status.label}
            </Badge>
          )}
          {spec ? <GoalTierBadge goalId={goal.id} spec={spec} /> : null}
          {shared ? <AssignedBadge names={[goal.assigned?.byName]} /> : null}
          {!notReady && status.reason ? (
            <span className="text-[12px] font-semibold text-fg">{status.reason}</span>
          ) : null}
        </div>
        <div>
          {kind ? <Label className="block">{kind}</Label> : null}
          <h1 className="mt-1 text-[23px] font-extrabold leading-[1.18] tracking-[-0.03em] text-fg [overflow-wrap:anywhere]">
            {goalTitle(item)}
          </h1>
          {goal.parentL1Title ? (
            <p className="mt-2 text-[13.5px] leading-[1.5] text-muted-fg">
              Part of <span className="font-bold text-fg">{goal.parentL1Title}</span>
              {!shared && objective?.weightage != null ? `, ${objective.weightage}% of your year.` : ""}
            </p>
          ) : null}
        </div>
      </header>

      <Block label="Where it stands">
        <p className="text-[14px] font-semibold leading-[1.5] text-fg">
          {standsLine(item, { hint: notReady ? readinessHint(readiness) : "", reading })}
        </p>
      </Block>

      <Block label="How it is measured">
        <p className="text-[14px] font-semibold leading-[1.5] text-fg">{measuredLine(spec, cadence)}</p>
        {weight ? <p className="mt-1 text-[12.5px] text-muted-fg">{weight}</p> : null}
      </Block>

      {ready ? (
        <Block>
          <div className="flex gap-3">
            <LivingLogo size={32} />
            <div className="min-w-0">
              <Label className="mb-1 block">What I noticed</Label>
              {noticedLines({ status, goal }).map((line) => (
                <p key={line} className="text-[13.5px] leading-[1.5] text-fg">
                  {line}
                </p>
              ))}
            </div>
          </div>
        </Block>
      ) : null}

      {ready && snapshots?.length > 0 ? <ChartBlock goalId={goal.id} spec={spec} snapshots={snapshots} /> : null}

      {status.cyc ? (
        <Block>
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <Label>This cycle</Label>
            <Label title="Counts only the windows that were due so far. A window counts as logged once it has an entry, whatever that entry contains.">
              {status.logged?.due > 0
                ? `${status.logged.done} of ${status.logged.due} due so far logged`
                : "Nothing due yet"}
            </Label>
          </div>
          <GoalWindows goalId={goal.id} cyc={status.cyc} fillable={fillable} openKeys={openKeys} onPick={onPickWindow} />
        </Block>
      ) : null}

      {spec ? (
        <div data-fly>
          <GoalTierLadder spec={spec} rubric={goal.rubric || goal.parentL1Rubric || null} />
        </div>
      ) : null}

      {onAsk ? (
        <Button size="lg" className="w-full shrink-0" onClick={onAsk} data-fly>
          Ask about this goal
        </Button>
      ) : null}
    </>
  );
}

function ChartBlock(props) {
  // The chart renders nothing without readings, so the block around it is
  // `empty:hidden` instead of an empty grey box.
  return (
    <section data-fly className="rounded-[16px] bg-card-alt px-4.5 py-4 empty:hidden">
      <GoalChart {...props} />
    </section>
  );
}
