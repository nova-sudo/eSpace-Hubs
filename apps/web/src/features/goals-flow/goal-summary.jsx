"use client";

/**
 * What surrounds the work on the goal page: `GoalSummary` above it (what the
 * goal is and where it stands, in one block) and `GoalDetails` after it (its
 * chart, its cycle, its achievement levels).
 */

import Link from "next/link";
import { Badge, Button, Label } from "@/components/ui";
import { AssignedBadge } from "@/features/assigned-goals";
import { CONNECT_PATH } from "@/features/goal-inputs";
import { GoalTierBadge, GoalTierLadder } from "@/features/goal-tiers";
import { readinessHint, readinessShortLabel } from "@/features/goal-widgets";
import { useHubLink } from "@/features/hubs";
import { isAssignedGoalId } from "@espace-devhub/shared/goal-specs";
import { humanizeKind } from "./flow-row-meta";
import { GoalChart } from "./goal-chart";
import { goalTitle, insightLines, measuredLine, standsLine, weightLine } from "./goal-copy";
import { GoalWindows } from "./goal-windows";

const BLOCK = "rounded-[16px] bg-card-alt px-4 py-3.5 sm:px-4.5 sm:py-4";

export function GoalSummary({ item, objective, cadence, readiness, className }) {
  const { goal, spec, status, invalidSpec, reading } = item;
  const ready = readiness === "ready";
  const notReady = !ready && !!spec;
  const shared = isAssignedGoalId(goal.id);
  const kind = [spec ? humanizeKind(spec.widget) : null, cadence].filter(Boolean).join(", ");
  const insights = ready ? insightLines({ status, goal }) : [];

  return (
    <div className={className}>
      <header data-fly className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {notReady ? (
            <Badge tone={["needs-context", "pending-approval", "changes-requested"].includes(readiness) ? "lemon" : "neutral"}>
              {readinessShortLabel(readiness) || "Not ready"}
            </Badge>
          ) : (
            <Badge tone={invalidSpec ? "peach" : status.tone} title={status.description}>
              {invalidSpec ? "Tracker data invalid" : status.label}
            </Badge>
          )}
          {/* Logged and on target are two facts: never the first one alone. */}
          {!notReady && status.target ? <Badge tone={status.target.tone}>{status.target.label}</Badge> : null}
          {spec ? <GoalTierBadge goalId={goal.id} spec={spec} /> : null}
          {shared ? <AssignedBadge names={[goal.assigned?.byName]} /> : null}
        </div>
        <h1 className="text-[21px] font-extrabold leading-[1.18] tracking-[-0.03em] text-fg [overflow-wrap:anywhere] sm:text-[23px]">
          {goalTitle(item)}
        </h1>
        {goal.parentL1Title ? (
          <p className="text-[13px] leading-[1.5] text-muted-fg max-sm:truncate">
            {kind ? `${kind}, part of ` : "Part of "}
            <span className="font-bold text-fg">{goal.parentL1Title}</span>
            {!shared && objective?.weightage != null ? `, ${objective.weightage}% of your year` : ""}
          </p>
        ) : null}
      </header>

      <section data-fly className={BLOCK} aria-label="Where it stands">
        <p className="text-[14px] font-semibold leading-[1.5] text-fg">
          {standsLine(item, { hint: notReady ? readinessHint(readiness) : "", reading })}
        </p>
        {insights.map((line) => (
          <p key={line} className="mt-0.5 text-[13.5px] leading-[1.5] text-fg">
            {line}
          </p>
        ))}
        <p className="mt-1 text-[12.5px] leading-[1.5] text-muted-fg">
          {[measuredLine(spec, cadence, status.missing), weightLine(goal)].filter(Boolean).join(" ")}
        </p>
        {status.missing ? <Connect missing={status.missing} /> : null}
      </section>
    </div>
  );
}

/** The way out of "Not connected": the settings tab where tools are connected. */
function Connect({ missing }) {
  const link = useHubLink();
  return (
    <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-2">
      <Button as={Link} href={link(CONNECT_PATH)} size="sm">
        Connect {missing.label}
      </Button>
      {missing.partial ? (
        <span className="text-[12.5px] text-muted-fg">
          {missing.part ? `${missing.part} can't be read without it.` : "Some parts can't be read without it."}
        </span>
      ) : null}
    </div>
  );
}

export function GoalDetails({ item, readiness, snapshots, fillable, openKeys, onPickWindow, onAsk, className }) {
  const { goal, spec, status } = item;
  return (
    <div className={className}>
      {readiness === "ready" && snapshots?.length > 0 ? (
        // The chart renders nothing without readings, so the block around it
        // is `empty:hidden` instead of an empty grey box.
        <section data-fly className={`${BLOCK} shrink-0 empty:hidden`}>
          <GoalChart goalId={goal.id} spec={spec} snapshots={snapshots} />
        </section>
      ) : null}

      {status.cyc ? (
        <section data-fly className={`${BLOCK} shrink-0`}>
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <Label>This cycle</Label>
            <Label title="Counts only the windows that were due so far. A window counts as logged once it has an entry; one that is only partly filled is marked.">
              {status.logged?.due > 0
                ? `${status.logged.done} of ${status.logged.due} due so far logged`
                : "Nothing due yet"}
            </Label>
          </div>
          <GoalWindows
            goalId={goal.id}
            cyc={status.cyc}
            partly={status.partly}
            fillable={fillable}
            openKeys={openKeys}
            onPick={onPickWindow}
          />
        </section>
      ) : null}

      {spec ? (
        <div data-fly className="shrink-0">
          <GoalTierLadder spec={spec} rubric={goal.rubric || goal.parentL1Rubric || null} />
        </div>
      ) : null}

      {onAsk ? (
        <Button size="lg" className="w-full shrink-0" onClick={onAsk} data-fly>
          Ask about this goal
        </Button>
      ) : null}
    </div>
  );
}
