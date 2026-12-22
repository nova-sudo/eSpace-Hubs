/** compare_cycles: this cycle's tiers against an archived one. */

import type { compareCycles } from "../../src/modules/mcp/analysis.js";
import { Badge, Card, Header, Row, Rows, Section, Stat, Stats, TIERS, mountCard, type CardProps, type Tone } from "../lib/index.js";

type Data = ReturnType<typeof compareCycles>;
type Change = Data["carriedOver"][number]["change"];

const CHANGE: Record<Change, { label: string; tone: Tone }> = {
  up: { label: "Up", tone: "mint" },
  down: { label: "Down", tone: "peach" },
  same: { label: "Same", tone: "neutral" },
  unknown: { label: "Not comparable", tone: "neutral" },
};
const ORDER: Change[] = ["down", "up", "same", "unknown"];

const tierName = (t: string | null) => TIERS.find((x) => x.value === t)?.label ?? "Not graded";

function CompareCycles({ data: d }: CardProps<Data>) {
  const moved = (c: Change) => d.carriedOver.filter((g) => g.change === c).length;
  const carried = [...d.carriedOver].sort((a, b) => ORDER.indexOf(a.change) - ORDER.indexOf(b.change));
  return (
    <Card>
      <Header title={`This cycle and ${d.archive.label}`}
        sub={d.archive.hasReportCard ? undefined : "The old cycle was archived without grades, so only the goals can be compared."} />
      <Stats>
        <Stat label="Goals" value={d.now.goals} note={`${d.then.goals} before`} />
        <Stat label="Tiers up" value={moved("up")} />
        <Stat label="Tiers down" value={moved("down")} />
      </Stats>
      {carried.length > 0 && (
        <Section title="Carried over">
          <Rows items={carried} render={(g, i) => (
            <Row key={i} title={g.title} sub={`${tierName(g.then)} before, ${tierName(g.now).toLowerCase()} now`}
              badge={<Badge tone={CHANGE[g.change].tone}>{CHANGE[g.change].label}</Badge>} />
          )} />
        </Section>
      )}
      <Titles title="New this cycle" items={d.newThisCycle} />
      <Titles title="Not carried over" items={d.notCarriedOver} />
    </Card>
  );
}

function Titles({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <Section title={title}>
      <Rows items={items} initial={3} render={(t, i) => <Row key={i} title={t} />} />
    </Section>
  );
}

mountCard<Data>(CompareCycles, { tool: "compare_cycles" });
