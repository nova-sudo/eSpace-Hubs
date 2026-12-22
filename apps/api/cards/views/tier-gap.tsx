/** gap_to_next_tier: where a goal stands and what the next tier takes. */

import type { gapToNextTier } from "../../src/modules/mcp/analysis.js";
import {
  Card, Footer, Header, Message, Meter, Section, TierBadge, mountCard, type CardProps,
} from "../lib/index.js";
import { GoalActions, Ladder } from "../shared/goal-view.js";

/** One shape for every branch the tool returns. */
type Data = Pick<ReturnType<typeof gapToNextTier>, "goal" | "currentTier" | "hasLadder" | "message" | "automatic"> & {
  nextTier: { tier: string; label: string; criterion: string | null } | null;
  ladder?: Array<{ tier: string; criterion: string | null }>;
  numericGap?: { window: string; logged: number; target: number; remaining: number; unit: string | null } | null;
};

function TierGap({ data: d }: CardProps<Data>) {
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
        </Section>
      ) : d.hasLadder ? (
        <Message tone="mint">{d.message}</Message>
      ) : (
        <Message tone="lemon">This goal has no tier criteria yet. Setting up its tracker adds them.</Message>
      )}
      {gap && (
        <Section title={gap.remaining === 0 ? `${gap.window}: target met` : `${gap.window}: ${gap.remaining}${unit} to go`}
          right={<span class="hint">{gap.logged} of {gap.target}{unit}</span>}>
          <Meter value={gap.logged} max={gap.target} label={`${gap.window} against the target`} />
        </Section>
      )}
      <Ladder tiers={(d.ladder ?? []).map((t) => ({ key: t.tier, criterion: t.criterion }))} current={d.currentTier?.tier ?? null} />
      {!d.automatic && (
        <Footer>
          <GoalActions goal={d.goal} hasTracker={d.hasLadder} />
        </Footer>
      )}
    </Card>
  );
}

mountCard<Data>(TierGap, { tool: "gap_to_next_tier" });
