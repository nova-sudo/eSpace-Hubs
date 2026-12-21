# Automatic Goal Tracking Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Track defects, dev environment restores and Claude PR share from provider data instead of hand entry.

**Architecture:** Pure metric modules in `features/integrations/metrics`, SWR hooks beside them that fetch and cache, one new `case` per metric in `useDataSource`, one widget per kind. Readings reach the grader, snapshots and Evidence through the existing live-reading store.

**Tech Stack:** Next.js 16, SWR, node:test via tsx, `@espace-devhub/shared`.

**Spec:** `docs/superpowers/specs/2026-12-21-automatic-goal-tracking-design.md`

## Global Constraints
- Missing data never counts as a pass: no rows gives `null`, not 0.
- "Not measured" appears for hours saved, on-call cover and preventive actions, on the tile and in the published reading.
- Default adoption target: `>= 70`. Default restore limit: `<= 120` minutes. Default defect target: `<= 10` percent.
- Design system v2 only: `Badge`, `Label`, tokens; no hex, no dashed borders.
- Provider calls go through `proxyFetch`, pooled at 4, merged-PR facts cached per item.

## Review Focus
1. Someone else changed the file last: the defect must not be charged to the dev.
2. A cancelled deploy between two good ones: no outage.
3. An environment that is still down: open, never within target.
4. A PR body that only discusses Claude Code: not counted.
5. A quarter with defects but no merged PRs: no rate, defects still listed.

### Task 1: Claude PR share per quarter
**Files:** Modify `metrics/assisted.js`, `use-data-source.js`, `label-share-widget.jsx`, `snapshots/capture-readings.js`; Test `metrics/assisted.test.js`
**Produces:** `hasAssistantSignature(mr): boolean`; `assistedSharePct(mrs, labels, {signature}): {pct, assisted, unassisted, total, matched, bySignature}|null`; `assistedByQuarter(mrs, labels, {signature, now}): {key, pct, assisted, total}[]`; `assistedTurnaround(mrs, labels, {signature}): {assistedDays, otherDays}`
- [ ] Failing tests: signature counts, prose mention does not, own labels ignore signature, empty quarter gives `pct: null`, turnaround split
- [ ] Implement, wire into `useDataSource`, tile and snapshot; run tests; commit

### Task 2: Defect rate
**Files:** Create `metrics/escaped-defects.js` (+ test), `hooks/use-escaped-defects.js`, `widgets/defect-rate-widget.jsx`; Modify `api-clients/{github,gitlab,jira}.js`, shared `types.js`, `types.d.ts`
**Produces:** `classifyFix(mr): {reason}|null`; `revertedNumber(mr): number|null`; `repairedPaths(paths): string[]`; `pickOrigin(origins): origin|null`; `rootCauseFrom(text): string|null`; `escapedDefects({mrs, fixes, now}): {rate, deliverables, defects, major, withRootCause}`
- [ ] Failing tests for each function, including Review Focus 1 and 5
- [ ] Implement metric, then clients, hook, tile with dispute; run tests; commit

### Task 3: Restore time
**Files:** Create `metrics/restore-time.js` (+ test), `hooks/use-environment-runs.js`, `widgets/restore-time-widget.jsx`, `analyst/environments-editor.jsx`; Modify `build-events.js`, `github-actions.js`, shared `validator.js`, `types.js`, `types.d.ts`, `spec-editors.jsx`, `review-pane.jsx`
**Produces:** `source.environments: {provider, repo?, branch?, workflow?, job?, runbook?}[]` (max 8); `restorations(events, now): {startedAt, restoredAt, minutes, open}[]`; `restoreSummary(envs, {limit, now}): {deploys, outages, within, open, worstMinutes, pct}|null`
- [ ] Failing tests, including Review Focus 2 and 3, and validator round-trip
- [ ] Implement metric, validator, hook, tile, editor; run tests; commit

### Task 4: AI, grader, snapshots, Evidence
**Files:** Modify `goal-prompt.ts`, `capture-readings.js`, `capture-coverage.test.js`, `goal-readings.js`, `use-source-live-status.js`, `CLAUDE.md`
- [ ] Failing tests: prompt names both kinds, every kind has a snapshot route
- [ ] Route both kinds, update prompt and docs; run every suite and typecheck; commit

### Task 5: Check in the browser and review
- [ ] Run the app, open each tile with data and without; fix what is wrong
- [ ] One fresh reviewer over the whole branch; fix confirmed findings
