/** What a tracker would be, before it is saved. How to log it is the save form's message. */

import type { TrackerPreview } from "../../src/modules/mcp/trackers.js";
import { Badge, Message, Row, Rows, Section, TierBadge, useDates } from "../lib/index.js";

export function TrackerPreviewView({ preview: p, notCovered }: { preview: TrackerPreview; notCovered: string[] }) {
  const date = useDates();
  const tiers = (p.tiers ?? p.perPeriodTiers ?? []).filter((t) => t.criterion);
  const facts = [p.cadence, p.unit, p.automatic ? "fills itself" : null].filter(Boolean).join(" · ");
  return (
    <>
      <Section title={p.kind ?? "Tracker"} right={p.needsApproval ? <Badge tone="lemon">Needs approval</Badge> : undefined}>
        {facts && <p class="sub">{facts}</p>}
        {p.reasoning && <p class="sub">{p.reasoning}</p>}
      </Section>
      {p.fields && p.fields.length > 0 && (
        <Section title="What you fill in">
          <Rows items={p.fields} render={(f) => <Row key={f.id} title={f.label} sub={f.optional ? "Optional" : undefined} />} />
        </Section>
      )}
      {tiers.length > 0 && (
        <Section title="How it is graded">
          <Rows items={tiers} render={(t) => <Row key={t.tier} title={t.criterion} right={<TierBadge tier={t.tier} />} />} />
        </Section>
      )}
      {p.plan && p.plan.periods.length > 0 && (
        <Section title={`${p.plan.periodCount} periods`}>
          <Rows items={p.plan.periods} initial={4} render={(x, i) => (
            <Row key={x.key} title={x.label || `Period ${i + 1}`} sub={x.dueAt ? `Due ${date(x.dueAt)}` : undefined} />
          )} />
        </Section>
      )}
      {notCovered.length > 0 && <Message tone="lemon">Not covered: {notCovered.join("; ")}</Message>}
    </>
  );
}
