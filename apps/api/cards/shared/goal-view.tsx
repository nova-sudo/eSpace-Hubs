/** One goal in depth, shown by the goal card and opened in place from every list of goals. */

import type { GoalDetail } from "../../src/modules/mcp/data.js";
import { useState } from "preact/hooks";
import { ToolView, useCard } from "../lib/card.js";
import { TIERS, TierBadge, useDates } from "../lib/goals.js";
import { can } from "../lib/host.js";
import { Badge, Button, Card, Footer, Header, Message, Meter, Row, Rows, Section } from "../lib/ui.js";
import { GoalForms } from "./form.js";

/** The button a goal needs most: set up its tracker, or log on it. */
export function GoalActions({ goal, hasTracker, size, kind }: {
  goal: { id: string; title: string };
  hasTracker: boolean;
  size?: "sm";
  kind?: "primary" | "secondary";
}) {
  const { canWrite, cover, refresh } = useCard();
  if (!canWrite || !can.callTools()) return null;
  const text = hasTracker ? "Log" : "Set up";
  return (
    <Button kind={kind} size={size} label={`${text}: ${goal.title}`}
      onClick={() => cover(
        <GoalFormCard goal={goal} hasTracker={hasTracker} onBack={(saved) => {
          cover(null);
          if (saved) void refresh().catch(() => {});
        }} />,
      )}>
      {text}
    </Button>
  );
}

/** A goal's log or tracker setup form as a card of its own, with Back. */
function GoalFormCard({ goal, hasTracker, onBack }: {
  goal: { id: string; title: string };
  hasTracker: boolean;
  onBack: (saved: boolean) => void;
}) {
  const [saved, setSaved] = useState(false);
  const done = () => setSaved(true);
  return (
    <Card>
      <Header title={goal.title} sub={hasTracker ? "Log progress" : "Set up a tracker"} onBack={() => onBack(saved)} />
      <GoalForms goalId={goal.id} tool={hasTracker ? "open_check_in" : "open_tracker_setup"} onSaved={done} />
    </Card>
  );
}

export function GoalView({ goalId, onBack }: { goalId: string; onBack: () => void }) {
  const { at } = useCard();
  // Keyed by the card's age, so a save followed by refresh() refetches the goal too.
  return (
    <Card>
      <ToolView<GoalDetail> key={at} tool="get_goal" args={{ goal_id: goalId }}>
        {(detail) => <GoalBody detail={detail} onBack={onBack} />}
      </ToolView>
    </Card>
  );
}

export function GoalBody({ detail: d, onBack }: { detail: GoalDetail; onBack?: () => void }) {
  const date = useDates();
  const grade = d.manager ?? d.ai;
  const note = d.manager ? d.manager.note : d.ai?.reasoning;
  const target = d.spec?.target;
  const latest = d.windows?.[0];
  const atLeast = target?.op === ">=" || target?.op === ">";
  const untracked = !d.spec;
  return (
    <>
      <Header title={d.goal.title} sub={d.l1?.title} right={!grade && d.spec?.delegated ? <Badge>Delegated</Badge> : <TierBadge tier={grade?.tier} />} onBack={onBack} />
      {untracked && <Message tone="lemon">No tracker yet, so progress isn't measured.</Message>}
      {!grade && d.spec?.delegated && <Message tone="lemon">Someone else judges this goal. It has no grade from them yet.</Message>}
      {d.spec?.untrackable && <Message tone="lemon">{d.spec.untrackable.reason}</Message>}
      {latest && latest.total !== null && target && atLeast && (
        <Section title={`${latest.label}: ${latest.total} of ${target.value}${latest.unit ? ` ${latest.unit}` : ""}`}>
          <Meter value={latest.total} max={target.value} label={`${latest.label} against the target`} />
        </Section>
      )}
      {grade && note && (
        <Section title={d.manager ? `${d.manager.gradedByName || "Your manager"}, ${date(grade.gradedAt)}` : `AI grade, ${date(grade.gradedAt)}`}>
          <p>{note}</p>
        </Section>
      )}
      <Ladder tiers={d.spec?.tiers ?? null} current={grade?.tier ?? null} />
      {d.windows && d.windows.length > 0 && (
        <Section title="Logged so far">
          <Rows items={d.windows} initial={4} render={(w) => (
            <Row key={w.key} title={w.label} right={
              <span>{w.total !== null ? `${w.total}${w.unit ? ` ${w.unit}` : ""}` : `${w.entries} ${w.entries === 1 ? "entry" : "entries"}`}</span>
            } />
          )} />
        </Section>
      )}
      {!d.windows && d.entries.length > 0 && (
        <Section title="Latest entries">
          <Rows items={d.entries} initial={3} render={(e) => (
            <Row key={e.ts} title={e.cells.map((c) => c.value).filter(Boolean).join(", ") || e.note || "Entry"} sub={date(e.ts)} />
          )} />
        </Section>
      )}
      {!untracked && d.entryCount === 0 && !d.spec?.source && <p class="sub">Nothing logged yet.</p>}
      {(untracked || !d.spec?.source) && (
        <Footer>
          <GoalActions goal={d.goal} hasTracker={!untracked} />
        </Footer>
      )}
    </>
  );
}

/** What each tier takes for this goal, with the current one marked. */
export function Ladder({ tiers, current }: {
  tiers: ReadonlyArray<{ key: string; criterion: string | null }> | null;
  current: string | null;
}) {
  const rungs = (tiers ?? []).filter((t) => t.criterion?.trim());
  if (rungs.length === 0) return null;
  return (
    <Section title="What each tier takes">
      <Rows items={rungs} render={(t) => (
        <Row key={t.key} title={TIERS.find((x) => x.value === t.key)?.label ?? t.key} sub={t.criterion}
          badge={t.key === current && <Badge tone={TIERS.find((x) => x.value === t.key)?.tone}>You're here</Badge>} />
      )} />
    </Section>
  );
}
