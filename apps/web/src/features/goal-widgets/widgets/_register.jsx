"use client";

/**
 * Side-effect module: binds every built-in widget to its SPEC_KIND in the
 * registry. Imported exactly once from `goal-widgets/index.js` so the
 * registrations happen at module load — no manual wiring at the component
 * level, no switch statements to maintain.
 *
 * Adding a 12th widget:
 *   1. Write `widgets/some-widget.jsx`.
 *   2. Add a `SPEC_KINDS.SOME` entry to `goal-specs/types.js`.
 *   3. Append one registerWidget(...) line here.
 *   That's it — the analyst, the grid, and the error boundary pick it up
 *   automatically.
 */

import { SPEC_KINDS, SPEC_VARIANTS } from "@/features/goal-specs";
import { registerWidget } from "../registry";

import { MergedCountWidget } from "./merged-count-widget";
import { ReviewRoundsWidget } from "./review-rounds-widget";
import { TurnaroundWidget } from "./turnaround-widget";
import { LinkageWidget } from "./linkage-widget";
import { TicketCycleWidget } from "./ticket-cycle-widget";
import { FirstPassRateWidget } from "./first-pass-rate-widget";
import { AssistedShareWidget } from "./assisted-share-widget";
import { LabelShareWidget } from "./label-share-widget";
import { TicketTypeShareWidget } from "./ticket-type-share-widget";
import { DefectRateWidget } from "./defect-rate-widget";
import { RestoreTimeWidget } from "./restore-time-widget";
import { DeployFrequencyWidget } from "./deploy-frequency-widget";
import { LeadTimeWidget } from "./lead-time-widget";
import { BuildPassRateWidget } from "./build-pass-rate-widget";
import { CodeRubricWidget } from "./code-rubric-widget";

import { CounterWidget } from "./counter-widget";
import { ScaleWidget } from "./scale-widget";
import { MilestoneWidget } from "./milestone-widget";
import { DateLogWidget } from "./date-log-widget";
import { FreeTextWidget } from "./free-text-widget";
import { BeforeAfterWidget } from "./before-after-widget";
import { IncidentLogWidget } from "./incident-log-widget";
import { RecurringMilestoneWidget } from "./recurring-milestone-widget";
import { ScorecardWidget } from "./scorecard-widget";
import { ComposedWidget } from "./composed-widget";

// AUTO widgets — read from integration sources via useDataSource.
registerWidget(SPEC_KINDS.MERGED_COUNT, {
  variant: SPEC_VARIANTS.AUTO,
  Component: MergedCountWidget,
  description: "Count of merged PRs/MRs in a window, with 8-week trend.",
});
registerWidget(SPEC_KINDS.REVIEW_ROUNDS, {
  variant: SPEC_VARIANTS.AUTO,
  Component: ReviewRoundsWidget,
  description: "Average reviewer comments per merged MR (you vs team p50).",
});
registerWidget(SPEC_KINDS.TURNAROUND, {
  variant: SPEC_VARIANTS.AUTO,
  Component: TurnaroundWidget,
  description: "Median open→merged duration + histogram.",
});
registerWidget(SPEC_KINDS.LINKAGE, {
  variant: SPEC_VARIANTS.AUTO,
  Component: LinkageWidget,
  description: "Percent of MRs referencing a Jira key.",
});
registerWidget(SPEC_KINDS.TICKET_CYCLE, {
  variant: SPEC_VARIANTS.AUTO,
  Component: TicketCycleWidget,
  description:
    "Median Jira ticket cycle (created → resolved) with day-bin histogram.",
});
registerWidget(SPEC_KINDS.FIRST_PASS_RATE, {
  variant: SPEC_VARIANTS.AUTO,
  Component: FirstPassRateWidget,
  description:
    "% of merged PRs that pass first review cleanly (≤1 reviewer comment).",
});
registerWidget(SPEC_KINDS.ASSISTED_SHARE, {
  variant: SPEC_VARIANTS.AUTO,
  Component: AssistedShareWidget,
  description:
    "% of merged PRs made with an AI assistant, by label or by the signature Claude Code leaves in the description. A lower bound: assisted work with neither can't be seen.",
});
registerWidget(SPEC_KINDS.LABEL_SHARE, {
  variant: SPEC_VARIANTS.AUTO,
  Component: LabelShareWidget,
  description:
    "% (or count) of merged PRs carrying a chosen label — bug, hotfix, tech-debt, anything the team applies. Picked from labels seen on your PRs. A lower bound — unlabelled work can't be seen.",
});
registerWidget(SPEC_KINDS.TICKET_TYPE_SHARE, {
  variant: SPEC_VARIANTS.AUTO,
  Component: TicketTypeShareWidget,
  description:
    "% (or count) of merged PRs whose linked Jira ticket is a Bug (or another type). Needs Jira; unlinked PRs are reported as unresolved, so this is a floor.",
});
registerWidget(SPEC_KINDS.DEFECT_RATE, {
  variant: SPEC_VARIANTS.AUTO,
  Component: DefectRateWidget,
  description:
    "Post-delivery defects per merged PR this quarter: reverts, bug and hotfix PRs matched to the PR they repair, with root cause where it was written down.",
});
registerWidget(SPEC_KINDS.RESTORE_TIME, {
  variant: SPEC_VARIANTS.AUTO,
  Component: RestoreTimeWidget,
  description:
    "How long each dev environment stayed broken this quarter, from its first failed deploy to the next good one, plus whether its runbook exists and is current.",
});
registerWidget(SPEC_KINDS.DEPLOY_FREQUENCY, {
  variant: SPEC_VARIANTS.AUTO,
  Component: DeployFrequencyWidget,
  description:
    "Count of successful CI builds / workflow runs in window, with 8-week trend.",
});
registerWidget(SPEC_KINDS.LEAD_TIME, {
  variant: SPEC_VARIANTS.AUTO,
  Component: LeadTimeWidget,
  description:
    "Median CI build duration (minutes) for successful runs in window, with duration histogram.",
});
registerWidget(SPEC_KINDS.BUILD_PASS_RATE, {
  variant: SPEC_VARIANTS.AUTO,
  Component: BuildPassRateWidget,
  description:
    "% of completed CI builds in window that succeeded (excludes still-running).",
});
registerWidget(SPEC_KINDS.CODE_RUBRIC, {
  variant: SPEC_VARIANTS.AUTO,
  Component: CodeRubricWidget,
  description:
    "AI-graded pull requests scored against the user's rubric (captured via spec.context).",
});

// MANUAL widgets — read/write via useGoalInputs.
registerWidget(SPEC_KINDS.COUNTER, {
  variant: SPEC_VARIANTS.MANUAL,
  Component: CounterWidget,
  description: "Running total with +1/-1/+5 buttons and weekly tallies.",
});
registerWidget(SPEC_KINDS.SCALE, {
  variant: SPEC_VARIANTS.MANUAL,
  Component: ScaleWidget,
  description: "1–5 rating with history sparkline.",
});
registerWidget(SPEC_KINDS.MILESTONE, {
  variant: SPEC_VARIANTS.MANUAL,
  Component: MilestoneWidget,
  description: "Checklist with add/remove + progress bar.",
});
registerWidget(SPEC_KINDS.DATE_LOG, {
  variant: SPEC_VARIANTS.MANUAL,
  Component: DateLogWidget,
  description: "Dated event log with optional note per entry.",
});
registerWidget(SPEC_KINDS.FREE_TEXT, {
  variant: SPEC_VARIANTS.MANUAL,
  Component: FreeTextWidget,
  description: "Dated journal entries.",
});
registerWidget(SPEC_KINDS.BEFORE_AFTER, {
  variant: SPEC_VARIANTS.MANUAL,
  Component: BeforeAfterWidget,
  description: "Baseline vs. current numeric with delta.",
});
registerWidget(SPEC_KINDS.INCIDENT_LOG, {
  variant: SPEC_VARIANTS.MANUAL,
  Component: IncidentLogWidget,
  description:
    "Per-incident log (severity + downtime + post-mortem). Rolls up MTTR and SLA-budget consumption.",
});
registerWidget(SPEC_KINDS.RECURRING_MILESTONE, {
  variant: SPEC_VARIANTS.MANUAL,
  Component: RecurringMilestoneWidget,
  description:
    "Milestone checklist that resets each cadence period. Tracks streak of complete periods.",
});
registerWidget(SPEC_KINDS.SCORECARD, {
  // SCORECARD lists AUTO in the meta but its actual `kind` is auto
  // or hybrid depending on its components. The registry's `variant`
  // here is informational; the validator owns the per-spec check.
  variant: SPEC_VARIANTS.AUTO,
  Component: ScorecardWidget,
  description:
    "Composite scorecard — 2-3 component sub-specs, weighted aggregate.",
});
registerWidget(SPEC_KINDS.COMPOSED, {
  // The generative widget — interprets a declarative `spec.fields[]`
  // schema at runtime. One component renders any field combination, so
  // the classifier can mint a new "widget type" as data.
  variant: SPEC_VARIANTS.MANUAL,
  Component: ComposedWidget,
  description:
    "Generative widget — renders a declarative field schema (checkbox/counter/scale/number/text/date/select/link) with per-field evidence.",
});
