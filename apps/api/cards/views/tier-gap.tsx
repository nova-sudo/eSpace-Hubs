/** gap_to_next_tier: where a goal stands and what the next tier takes, or every goal by how close it is. */

import type { ComponentChildren } from "preact";
import type { TierDistance, closestToNextTier, gapToNextTier } from "../../src/modules/mcp/analysis.js";
import type { TargetStanding } from "../../src/modules/mcp/standing.js";
import {
  Badge, Card, Chevron, Footer, Header, Message, Meter, Rows, Section, TierBadge, can, mountCard, useViews, type CardProps, type Tone,
} from "../lib/index.js";
import { GoalActions, GoalView, Ladder } from "../shared/goal-view.js";

/** One shape for every branch the tool returns. */
type Data = Pick<ReturnType<typeof gapToNextTier>, "goal" | "currentTier" | "hasLadder" | "message" | "automatic"> & {
  nextTier: { tier: string; label: string; criterion: string | null } | null;
  ladder?: Array<{ tier: string; criterion: string | null }>;
  numericGap?: { window: string; logged: number; target: number; remaining: number; unit: string | null } | null;
  pace?: TargetStanding | null;
  toNextTier?: TierDistance | null;
};
type All = ReturnType<typeof closestToNextTier>;

function TierGap(props: CardProps<Data | All>) {
  return "goals" in props.data ? <Closest data={props.data} /> : <OneGoal data={props.data} />;
}

/** One goal's line, which opens it where the card can. */
function Goal({ id, title, open, children }: { id: string; title: string; open: (id: string) => void; children: ComponentChildren }) {
  const body = (
    <>
      <span class="goal-line">
        <span class="row-title grow">{title}</span>
        {can.callTools() && <Chevron turn="right" />}
      </span>
      {children}
    </>
  );
  return can.callTools() ? <button type="button" class="goal-row" onClick={() => open(id)}>{body}</button> : <div class="goal-row">{body}</div>;
}

/** Every goal, the closest to its next tier first. */
function Closest({ data }: { data: All }) {
  const { view, open, back } = useViews<string | null>(null);
  if (view) return <GoalView goalId={view} onBack={back} />;
  const measured = data.goals.filter((g) => g.distance);
  const words = data.goals.filter((g) => !g.distance);
  const held = data.noTiers.filter((g) => g.pace);
  const bare = data.noTiers.filter((g) => !g.pace);
  const row = (g: All["goals"][number]) => (
    <li key={g.id} class="row">
      <Goal id={g.id} title={g.title} open={open}>
        <span class="row-sub">{g.distance ? `${g.distance.text} ` : ""}{g.nextTier}: {g.criterion}</span>
        {g.distance && <Meter value={Math.round(g.distance.share * 100)} max={100} label={`Percent of the way to ${g.nextTier}`} />}
      </Goal>
    </li>
  );
  return (
    <Card>
      <Header title="Closest to the next tier"
        sub={measured.length > 0 ? "By each goal's own number. A tier can ask for more than the number." : "No goal has a number to measure this by."} />
      {measured.length > 0 && <Rows items={measured} render={row} />}
      {words.length > 0 && <Section title="Tiers described in words"><Rows items={words} initial={3} render={row} /></Section>}
      {held.length > 0 && (
        <Section title="A target, but no tiers">
          <Rows items={held} initial={5} render={(g) => (
            <li key={g.id} class="row"><Goal id={g.id} title={g.title} open={open}><span class="row-sub">{g.pace}</span></Goal></li>
          )} />
        </Section>
      )}
      {bare.length > 0 && <p class="hint">No tier criteria yet: {bare.map((g) => g.title).join(", ")}.</p>}
      {data.atTop.length > 0 && <p class="hint">Nothing higher to reach: {data.atTop.join(", ")}.</p>}
    </Card>
  );
}

function OneGoal({ data: d }: { data: Data }) {
  const gap = d.numericGap;
  const unit = gap?.unit ? ` ${gap.unit}` : "";
  return (
    <Card>
      <Header title={d.goal.title}
        sub={d.currentTier ? (d.currentTier.decidedBy === "manager" ? "Graded by your manager" : "Graded by AI") : "Not graded yet"}
        right={<TierBadge tier={d.currentTier?.tier} />} />
      {d.nextTier ? (
        <Section title={`To reach ${d.nextTier.label}`}>
          <p>{d.nextTier.criterion}</p>
          {d.toNextTier && d.nextTier.tier !== "achieved" && <p class="sub">{d.toNextTier.text}</p>}
        </Section>
      ) : d.hasLadder ? (
        <Message tone="mint">{d.message}</Message>
      ) : (
        <Message tone="lemon">This goal has no tier criteria yet. Setting up its tracker adds them.</Message>
      )}
      {gap && (
        <Section title={gap.remaining === 0 ? `${gap.window}: target met` : `${gap.window}: ${gap.remaining}${unit} to go`}
          right={d.pace ? <Badge tone={d.pace.tone as Tone}>{d.pace.label}</Badge> : <span class="hint">{gap.logged} of {gap.target}{unit}</span>}>
          <Meter value={gap.logged} max={gap.target} label={`${gap.window} against the target`} />
          {d.pace && <p class="hint">{gap.logged} of {gap.target}{unit}</p>}
        </Section>
      )}
      {!gap && d.pace && <Message tone={d.pace.tone as Tone}>{d.pace.text}</Message>}
      <Ladder tiers={(d.ladder ?? []).map((t) => ({ key: t.tier, criterion: t.criterion }))} current={d.currentTier?.tier ?? null} />
      {!d.automatic && (
        <Footer>
          <GoalActions goal={d.goal} hasTracker={d.hasLadder} />
        </Footer>
      )}
    </Card>
  );
}

mountCard<Data | All>(TierGap, { tool: "gap_to_next_tier" });
