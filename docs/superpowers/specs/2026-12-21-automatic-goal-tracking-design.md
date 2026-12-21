# Automatic goal tracking: defects, dev environments, agentic adoption

Date: 2026-12-21 · Status: approved in chat

## Intent

Three org-wide goals are typed in by hand today: post-delivery defects, dev
environment restoration and agentic adoption. They should fill themselves for
every dev from tools the app already reads, with at most a one-time setup.

Not goals: measuring hours saved, on-call cover, or whether a preventive action
was closed. No tool the app reads knows these, so each says "not measured".

Failure would be: missing data read as a pass, or a number that claims more
than was measured.

## Behaviour

### Agentic adoption (`ASSISTED_SHARE`, extended)
- Claude PRs / all merged PRs, per quarter, current quarter as the headline.
- A PR counts when it has an assistant label, or Claude Code's own signature in
  its description ("Generated with Claude Code" or a "Co-Authored-By: Claude"
  line). A mention of Claude Code in prose does not count.
- A goal that names its own labels counts only those labels.
- Median open-to-merge time is shown for Claude and other PRs side by side.
- Hours saved: "not measured", on the tile and in what the grader reads.
- Default target 70%, from the objective ("more than 70% of project tasks").

### Post-delivery defects (`DEFECT_RATE`, new)
- Deliverables: the dev's PRs merged this quarter.
- Defect: a merged PR, by anyone, in a repo the dev ships to, that is a revert,
  is labelled bug or hotfix, comes from a hotfix branch or title, or links a
  Jira ticket of type Bug. A plain "fix:" title is not enough.
- It counts against the PR that last changed the files it repairs. A revert
  that names its PR uses that PR.
- Root cause comes from the fix PR's or ticket's "root cause" section. If there
  is none it shows as missing.
- The dev can dispute a match. A disputed defect still counts, marked as
  disputed, until the manager grades it, so disputing cannot raise a grade.
- Rate = defects / deliverables. No deliverables means no rate, never 0%.

### Dev environment restoration (`RESTORE_TIME`, new)
- One-time setup: the dev's environments, each a repo + branch + deploy
  workflow, or a Jenkins job, plus an optional runbook file.
- Restore time: first failed deploy to the next successful one, start of the
  failed run to end of the good one. Cancelled runs are neither.
- An environment still failing counts as open, with its age so far.
- The runbook shows as found or missing, with the date it last changed.
- On-call cover: "not measured", until a manager confirms it in their grade.
- No deploy runs means no reading. No failures reads as "no failures in N
  deploys", never as a 0-minute restore.

## Approaches
1. **New automatic trackers read in the browser (chosen).** Same path as every
   other automatic tracker, with no new tokens and a dumb proxy. Limit: figures
   refresh when the dev or their page is open, like the existing ones.
2. A server job computing them for everyone. It would refresh without visits,
   but needs provider logic in the API, which the architecture forbids today.
3. Prefilling the manual logs. Less code, but devs still confirm every entry.

## Constraints
- Goal Hubs rules in `CLAUDE.md`: pure metrics, dumb proxy, barrel imports,
  design system v2.
- GitHub and GitLab both supported. Provider calls capped, pooled and cached.
- Existing goals keep working. A saved incident log is not converted by itself.

## Left to the builder
File layout, caps, wording on the tiles, and tests.
