"use client";

/**
 * /[hub]/plan — the Goal Completion Plan: what is left to reach the tier
 * the user wants on each goal. The same plan the chat edits.
 */

import Link from "next/link";
import { Button, Card, Loading, PageContainer, PageHeader } from "@/components/ui";
import { useHubLink } from "@/features/hubs";
import { NeedsLevels } from "./needs-levels";
import { PlanActions } from "./plan-actions";
import { needsLevels, planCounts, planView } from "./plan-view";
import { TargetsOverview } from "./targets-overview";
import { useCompletionPlan } from "./use-completion-plan";

export function CompletionPlanPage() {
  const { data, error, refreshing, reload } = useCompletionPlan();
  const view = planView({ data, error });
  const { done, total } = planCounts(data?.goals ?? []);
  return (
    <PageContainer>
      <PageHeader
        crumb="Goals"
        title="Completion plan."
        subtitle="What is left to do, and by when, to reach the tier you want on each goal. Only you can see it."
        right={view === "checklist" ? <span className="text-[14.5px] font-bold tabular-nums text-fg">{done} of {total} done</span> : null}
      />
      {data && error ? (
        <Notice>
          <span>Couldn&apos;t check for changes, so this may be out of date.</span>
          <Button variant="soft" size="sm" disabled={refreshing} onClick={reload}>Try again</Button>
        </Notice>
      ) : null}
      <div className="flex flex-col gap-4">
        <PlanBody view={view} data={data} error={error} refreshing={refreshing} reload={reload} />
        {data ? <NeedsLevels goals={needsLevels(data)} /> : null}
      </div>
    </PageContainer>
  );
}

function PlanBody({ view, data, error, refreshing, reload }) {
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
    case "checklist":
      return <PlanActions goals={data.goals} />;
    case "draft":
      return (
        <>
          <Notice className="mb-0">This is a draft from the chat. It isn&apos;t saved as your plan yet.</Notice>
          <PlanActions goals={data.goals} />
        </>
      );
    case "targets":
      return <TargetsOverview candidates={data.candidates} />;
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

function Notice({ children, className = "mb-4" }) {
  return (
    <div role="status" className={`flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-lg)] bg-lemon p-3.5 text-[13px] font-semibold text-lemon-ink ${className}`}>
      {children}
    </div>
  );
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
