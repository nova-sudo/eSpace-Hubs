"use client";

import { useState } from "react";
import { Button, Card, ConfirmDialog, Label, Section } from "@/components/ui";
import { clearAutoSnapshots, useBackfill, useSnapshots } from "@/features/snapshots";
import { useIntegrations } from "@/features/integrations";

/**
 * Keep this list TRUE. It's the privacy contract a user reads before
 * deciding what to type in. Facts, as of the current backend:
 *   - Managers with the Manager hub can read their reports' goal
 *     health, goal detail (readings, evidence, verdicts) and review
 *     packets — apps/api/src/modules/manager/routes.ts, gated by the
 *     MANAGER_TEAM_VIEW capability and the managerId link.
 *   - Snapshots, goals, readings and grades are server-side per account.
 *   - First-party cookies only: the session cookie, plus a "trusted
 *     browser" cookie if the user ticked "Trust this browser".
 */
const HONEST_LIST = [
  [
    "No leaderboard.",
    "Your metrics are never ranked against teammates inside this tool. Comparisons are you vs. your own baseline.",
  ],
  [
    "Only your manager can see your board.",
    "If an admin has linked you to a manager, that manager (and only that manager) can read your goal health, goal detail and review packets from the Manager hub. There is no org-wide dashboard and no export of your data to HR systems.",
  ],
  [
    "No usage telemetry.",
    "We don't track which tiles you look at, which tickets you hover, or when you open the app. Server logs record request outcomes for debugging, never your goal text.",
  ],
  [
    "Two cookies at most.",
    "We set your eSpace Hubs session cookie and, if you ticked “Trust this browser”, a random token that skips the two-factor code here for 30 days (Settings → Account → Forget all removes it). There are no third-party or advertising cookies; the GitHub sign-in uses a short-lived, browser-only state value.",
  ],
];

const SCHEDULE = [
  ["Frequency", "Once per work week, Sunday to Thursday. Opening your pages after the week ends saves all of it. If you don't, our server saves what you logged by hand, without pull request numbers."],
  ["Retention", "The whole performance cycle (calendar year). Past cycles stay readable as report cards."],
  ["Where it lives", "In your account on our server, so it is there on every device."],
];

export function SnapshotsPrefsTab({ onSwitchTab }) {
  return (
    <div className="flex flex-col gap-8">
      <Section title="Cycle history">
        <BackfillCard onSwitchTab={onSwitchTab} />
      </Section>
      <Section title="Snapshot schedule">
        <Card className="p-6">
          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {SCHEDULE.map(([term, detail]) => (
              <div key={term}>
                <dt>
                  <Label>{term}</Label>
                </dt>
                <dd className="mt-1 text-[13px] leading-[1.5] text-fg">{detail}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-4 text-[12px] leading-[1.5] text-muted-fg">
            Everyone has the same schedule, so weeks can be compared.
          </p>
        </Card>
      </Section>
      <Section title="What we do and don't do with your data">
        <Card className="p-6">
          {HONEST_LIST.map(([title, body]) => (
            <div key={title} className="border-t border-line py-3.5 first:border-t-0 first:pt-0 last:pb-0">
              <div className="mb-1 text-[15px] font-bold text-fg">{title}</div>
              <div className="text-[13px] leading-[1.5] text-muted-fg">{body}</div>
            </div>
          ))}
        </Card>
      </Section>
    </div>
  );
}

/**
 * Manual backfill control. The top-of-page BackfillBanner already
 * surfaces this when `missingWeeks > 0`, but the banner self-hides
 * once history is covered (and is easy to dismiss-by-scrolling-past).
 * Settings is a more discoverable home for re-running the synthesis
 * on demand, e.g. after a fresh GitHub reconnect that newly populated
 * the events feed.
 *
 * The button is idempotent: with zero missing weeks the click is a
 * no-op. We disable it explicitly in that state so the user doesn't
 * wonder whether something fired silently.
 */
function BackfillCard({ onSwitchTab }) {
  const { run, isRunning, progress, missingWeeks, savedWeeks, totalWeeks } = useBackfill();
  const { snapshots } = useSnapshots();
  const [asking, setAsking] = useState(false);
  const autoCount = snapshots.filter((s) => s.capturedBy === "auto").length;
  // Backfill synthesises PR-derived weeks — with no code host connected it
  // can only overwrite history with zeros, so it waits for one.
  const { isConnected } = useIntegrations();
  const hasCodeHost = isConnected("github") || isConnected("gitlab");

  // Reset path — wipes AUTO snapshots so a previous bad backfill (e.g.
  // ran while a data source was returning empty) can be re-synthesised
  // from scratch. Manual snapshots are preserved. The follow-up run()
  // re-enumerates from a freshly-cleared store so every completed week
  // re-enters the work queue. Awaiting the clear avoids racing the
  // delete requests against the re-synthesis POSTs.
  const handleResetAndRebackfill = async () => {
    setAsking(false);
    await clearAutoSnapshots();
    void run();
  };

  return (
    <Card className="p-6">
      <div className="flex flex-col justify-between gap-x-6 gap-y-4 sm:flex-row sm:items-start">
        <div className="max-w-[560px]">
          <Label>
            {missingWeeks > 0
              ? `${savedWeeks} of ${savedWeeks + missingWeeks} finished weeks saved`
              : `${savedWeeks} finished week${savedWeeks === 1 ? "" : "s"} saved`}
          </Label>
          <div className="mt-2 text-[17px] font-bold text-fg">
            Rebuild this year&apos;s weeks from your connected tools
          </div>
          <p className="mt-2 text-[13px] leading-[1.55] text-muted-fg">
            Works out every finished week of this year again from GitHub, GitLab and Jira, and
            replaces the saved numbers. Use it when a week was saved while a tool was not connected.
            Your notes are kept. For weeks older than about 90 days, reviews given stay unknown,
            because GitHub doesn&apos;t keep that history.
          </p>
          <p className="mt-2 text-[12px] leading-[1.5] text-muted-fg">
            <span className="font-semibold text-fg">Delete and rebuild</span> first deletes the weeks
            that were saved for you. Weeks you saved with Snapshot now are kept.
          </p>
          {isRunning && progress ? (
            <div className="mt-3 inline-flex items-center gap-2 text-[12px] text-muted-fg">
              <span className="block h-1.5 w-1.5 animate-pulse rounded-full bg-ink" />
              Building week {progress.done} of {progress.total}…
            </div>
          ) : null}
        </div>
        <div className="flex flex-col items-stretch gap-2">
          <Button
            onClick={() => run()}
            disabled={isRunning || totalWeeks === 0 || !hasCodeHost}
            aria-describedby={!hasCodeHost ? "backfill-needs-host" : undefined}
            title={
              totalWeeks === 0
                ? "No week of this year has finished yet."
                : undefined
            }
          >
            {isRunning ? "Running…" : "Rebuild weeks"}
          </Button>
          <Button
            variant="ghost"
            onClick={() => setAsking(true)}
            disabled={isRunning || !hasCodeHost || autoCount === 0}
          >
            Delete and rebuild
          </Button>
          {!hasCodeHost ? (
            <p id="backfill-needs-host" className="text-[12px] sm:max-w-[200px] leading-[1.45] text-muted-fg">
              Connect GitHub or GitLab first.{" "}
              <button
                type="button"
                onClick={() => onSwitchTab?.("integrations")}
                className="link-target font-semibold text-fg underline"
              >
                Open Integrations
              </button>
            </p>
          ) : null}
        </div>
      </div>
      <ConfirmDialog
        open={asking}
        title={`Delete and rebuild ${autoCount} week${autoCount === 1 ? "" : "s"}?`}
        body={`This deletes the ${autoCount} week${autoCount === 1 ? "" : "s"} that ${autoCount === 1 ? "was" : "were"} saved for you, notes included, and builds them again from your connected tools. Weeks you saved yourself are kept.`}
        confirmLabel="Delete and rebuild"
        onClose={() => setAsking(false)}
        onConfirm={() => void handleResetAndRebackfill()}
      />
    </Card>
  );
}
