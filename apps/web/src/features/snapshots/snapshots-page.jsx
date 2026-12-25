"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import dynamic from "next/dynamic";
import { DrillDownNav } from "@/components/shell/drill-down-nav";
import { Button, Card, Label, LivingLogo, PageContainer, PageHeader, PageLoading, useFlyIn, usePageStatus } from "@/components/ui";
import { useGoalSpecs } from "@/features/goal-specs";
import { useGoals } from "@/features/goals";
import { plural } from "@/lib/fmt";
import { beforeAfterDirection } from "./capture-readings";
import {
  METRICS,
  compareGoals,
  compareMetrics,
  comparisonPresets,
  comparisonSummary,
  latestComparable,
  resolvePair,
  weekName,
} from "./compare-weeks";
import { GoalComparison } from "./goal-comparison";
import { getNoteDrafts, subscribeNoteDrafts, unsavedNoteWeeks } from "./note-drafts";
import { MetricCards } from "./metric-cards";
import { SnapshotNow } from "./snapshot-now";
import { LoadFailed, StartingState } from "./snapshot-states";
import { SnapshotTable } from "./snapshot-table";
import { useCapture } from "./use-capture";
import { useSnapshots } from "./use-snapshots";
import { WeekNote } from "./week-note";
import { SideToggle, WeekPicker } from "./week-picker";

/** Recharts is large, and this page's barrel is on every page. The card holds the chart's own height. */
const TrendChart = dynamic(() => import("./trend-chart").then((m) => m.TrendChart), {
  ssr: false,
  loading: () => <Card padding={0} className="min-h-[332px]" aria-hidden="true" />,
});

/** Snapshots: two saved weeks side by side, and what changed between them. */
export function SnapshotsPage() {
  const { snapshots, fetched, loading, error, retry } = useSnapshots();
  const { allGoals, fetched: goalsFetched, error: goalsError, retry: retryGoals } = useGoals(); // incl. shared goals
  const { specs, fetched: specsFetched, error: specsError } = useGoalSpecs();
  const capture = useCapture();

  const empty = snapshots.length === 0;
  // The goals name the readings, so the page waits for them too, unless
  // they failed: the weeks are still worth showing then.
  const named = (goalsFetched || goalsError) && (specsFetched || specsError);
  // Once named, a retry of the goals must not take the page away again.
  const [settled, setSettled] = useState(false);
  if (named && !settled) setSettled(true);
  const waiting = empty ? !fetched || loading : !named && !settled;
  const failed = !waiting && empty && Boolean(error);
  const view = waiting ? "loading" : failed ? "error" : empty ? "starting" : snapshots.length === 1 ? "one" : "compare";

  usePageStatus(view === "error" ? "error" : view === "loading" || capture.capturing ? "loading" : "rest");
  const root = useFlyIn(!waiting, view);

  if (waiting) return <PageLoading title="Snapshots" label="Loading snapshots" />;

  const shared = {
    snapshots,
    capture,
    goals: allGoals,
    specs,
    goalsError: goalsFetched ? null : goalsError,
    retryGoals,
  };
  return (
    // The bottom padding keeps the last card clear of the agent's logo.
    <PageContainer className="pb-32">
      <div ref={root} className="flex flex-col gap-3.5">
        <div data-fly>
          <PageHeader
            crumb="Your year, week by week"
            title="Snapshots."
            subtitle="One reading per work week, Sunday to Thursday. Finished weeks are saved for you; Snapshot now saves the week in progress."
          />
          <DrillDownNav className="mb-1" />
        </div>
        {view === "error" ? (
          <LoadFailed error={error} loading={loading} onRetry={retry} />
        ) : view === "starting" ? (
          <StartingState capture={capture} />
        ) : view === "one" ? (
          <OneWeek {...shared} />
        ) : (
          <CompareWeeks {...shared} />
        )}
      </div>
    </PageContainer>
  );
}

/** Only one week saved: that week alone, and what comparing needs. */
function OneWeek({ snapshots, capture, goals, specs, goalsError, retryGoals }) {
  const [week] = snapshots;
  const comparison = useMemo(() => compareGoals({ older: null, newer: week, goals, specs }), [week, goals, specs]);
  return (
    <>
      <Card data-fly className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <div className="min-w-0 flex-1">
          <h2 className="text-[18px] font-extrabold tracking-[-0.02em]">Only one week is saved so far</h2>
          <p className="mt-0.5 text-[13.5px] text-muted-fg">
            Comparing needs two weeks. The next finished week is saved for you, or use Snapshot now.
          </p>
        </div>
        <SnapshotNow capture={capture} />
      </Card>
      <MetricCards metrics={compareMetrics(null, week)} />
      <GoalComparison older={null} newer={week} comparison={comparison} goalsError={goalsError} onRetryGoals={retryGoals} />
      <WeekNote snapshot={week} />
    </>
  );
}

function CompareWeeks({ snapshots, capture, goals, specs, goalsError, retryGoals }) {
  const [picked, setPicked] = useState({ from: null, to: null });
  const [side, setSide] = useState("from");
  const [metric, setMetric] = useState("merged");

  // Nothing picked: open on the latest weeks that have something in common.
  const start = useMemo(
    () =>
      latestComparable(snapshots, (a, b) => {
        const names = { older: "", newer: "" };
        const { rows } = compareGoals({ older: a, newer: b, goals, specs, names, beforeAfterFor: beforeAfterDirection });
        if (rows.some((r) => r.change.comparable)) return 2;
        return compareMetrics(a, b).some((m) => m.delta != null) ? 1 : 0;
      }),
    [snapshots, goals, specs],
  );
  const pair = resolvePair(snapshots, picked, start);
  const drafts = useSyncExternalStore(subscribeNoteDrafts, getNoteDrafts, getNoteDrafts);
  const { newer } = pair;
  const older = pair.same ? null : pair.older;
  const withYear = Boolean(older) && older.week.slice(-4) !== newer.week.slice(-4);
  const comparison = useMemo(
    () =>
      compareGoals({
        older,
        newer,
        goals,
        specs,
        names: { older: older ? weekName(older.week).toLowerCase() : "", newer: weekName(newer.week).toLowerCase() },
        beforeAfterFor: beforeAfterDirection,
      }),
    [older, newer, goals, specs],
  );
  const metrics = compareMetrics(older, newer);
  const summary = comparisonSummary({ older, newer, same: pair.same, rows: comparison.rows, metrics, goalsKnown: !goalsError });
  const presets = comparisonPresets(snapshots);
  const latest = snapshots[0];
  // Said only for the default pair: a person who picked knows what they see.
  const waiting = !picked.from && !picked.to && start > 0 ? weekName(latest.week) : null;
  const shown = [older?.week, newer.week];
  const unsaved = unsavedNoteWeeks(snapshots, drafts).filter((w) => !shown.includes(w));

  // Tap From, then a week, then a second week: choosing From moves on to To.
  function pick(week) {
    setPicked({ from: pair.from, to: pair.to, [side]: week });
    if (side === "from") setSide("to");
  }

  return (
    <>
      <Card data-fly className="flex flex-wrap items-center gap-4">
        <LivingLogo size={40} state={capture.capturing ? "work" : "rest"} />
        <div className="min-w-[240px] flex-1" aria-live="polite">
          <h2 className="text-[18px] font-extrabold tracking-[-0.02em]">{summary.title}</h2>
          <p className="text-[13.5px] text-muted-fg">{summary.detail}</p>
          {waiting ? (
            <p className="text-[13.5px] text-muted-fg">
              {waiting} is saved, but has nothing to compare with the week before it yet. These are the latest weeks that do.
            </p>
          ) : null}
        </div>
        <div role="group" aria-label="Quick comparisons" className="flex flex-wrap gap-1.5">
          {presets.map((p) => {
            const on = older?.week === p.from && newer.week === p.to;
            return (
              <Button
                key={p.id}
                size="lg"
                variant={on ? "ink" : "soft"}
                className="px-3.5 text-[13px]"
                aria-pressed={on}
                onClick={() => setPicked({ from: p.from, to: p.to })}
              >
                {p.label}
              </Button>
            );
          })}
        </div>
      </Card>

      <WeekPicker snapshots={snapshots} pair={pair} side={side} onSide={setSide} onPick={pick} />

      <MetricCards metrics={metrics} olderName={older ? weekName(older.week, withYear) : null} selected={metric} onSelect={setMetric} />

      <GoalComparison
        older={older}
        newer={newer}
        comparison={comparison}
        goalsError={goalsError}
        onRetryGoals={retryGoals}
        footer={<SnapshotNow capture={capture} />}
      />

      <div className="grid gap-3.5 lg:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)]">
        <TrendChart
          snapshots={snapshots}
          metric={METRICS.find((m) => m.id === metric)}
          from={pair.from}
          to={pair.to}
          onSelect={pick}
        />
        <div className="flex flex-col gap-3.5">
          {older ? <WeekNote key={older.week} snapshot={older} withYear={withYear} /> : null}
          <WeekNote key={newer.week} snapshot={newer} withYear={withYear} />
          {/* A note left half written stays in reach after another week is chosen. */}
          {unsaved.map((w) => (
            <WeekNote key={w} snapshot={snapshots.find((s) => s.week === w)} withYear={withYear} />
          ))}
        </div>
      </div>

      <section className="mt-2">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-x-5 gap-y-2">
          <h2 className="text-[18px] font-bold tracking-[-0.01em]">
            All snapshots <Label className="ml-1.5">{plural(snapshots.length, "week")}</Label>
          </h2>
          <SideToggle pair={pair} side={side} onSide={setSide} onCard={false} />
        </div>
        <SnapshotTable snapshots={snapshots} pair={pair} onPick={pick} />
      </section>
    </>
  );
}
