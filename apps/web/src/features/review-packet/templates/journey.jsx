"use client";

import { motion } from "framer-motion";
import { Card, Label } from "@/components/ui";
import { displayedTier, packetGoals } from "../packet-format";
import { useMotionPresets } from "./shared/motion";
import { EmptyPacket, EvidenceDetails, GoalFacts, PacketIntro, PacketOutro, PeriodStrip } from "./shared/packet-parts";
import { TierChip } from "./shared/tier-chip";
import { WeightRing } from "./shared/weight-ring";
import { elapsedWindows, journeyOrder, windowSummary } from "./shared/window-state";

const LEGEND = [
  { label: "Logged", bg: "bg-mint" },
  { label: "Missed", bg: "bg-peach" },
  { label: "Open now", bg: "bg-sky" },
];

function GoalRow({ goal, mode, item }) {
  const elapsed = elapsedWindows(goal.windows);
  return (
    <motion.li variants={item} className="flex flex-col gap-2.5 rounded-[var(--radius-lg)] bg-card px-4 py-3">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1 basis-48">
          <p className="m-0 break-words text-[14px] font-semibold text-fg">{goal.title}</p>
          <GoalFacts goal={goal} />
        </div>
        <TierChip tier={displayedTier(goal)} manager={!!goal.managerVerdict?.tier} />
      </div>
      {elapsed.length ? (
        <div className="flex flex-col gap-1.5">
          <Label>{windowSummary(goal.windows).text}</Label>
          <PeriodStrip windows={goal.windows} />
        </div>
      ) : null}
      {mode === "page" ? <EvidenceDetails items={goal.evidence} /> : null}
    </motion.li>
  );
}

/** The cycle period by period: each goal carries its own strip, so no goal shows another one's gaps. */
export function Journey({ payload, mode = "page" }) {
  const { reduced, container, item } = useMotionPresets();
  const preview = mode === "preview";
  const goalCount = packetGoals(payload).length;
  if (!goalCount && !payload.summary && !payload.starred.length && !payload.untracked.length) return <EmptyPacket />;

  const ordered = journeyOrder(payload.objectives).filter((o) => o.goals.length || o.reading);
  const objectives = preview ? ordered.slice(0, 1) : ordered;
  const anyPeriods = packetGoals(payload).some((g) => elapsedWindows(g.windows).length);

  return (
    <div className="flex flex-col gap-4" data-mode={mode}>
      <PacketIntro payload={payload} preview={preview} />
      {anyPeriods ? (
        <ul aria-label="What the colours mean" className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-[12px] font-semibold text-muted-fg">
          {LEGEND.map((l) => (
            <li key={l.label} className="flex items-center gap-1.5">
              <span aria-hidden="true" className={`h-3 w-3 rounded-[4px] ${l.bg}`} />
              {l.label}
            </li>
          ))}
        </ul>
      ) : null}
      {objectives.map((o) => (
        <motion.section key={o.id} variants={container} initial={reduced ? false : "hidden"} animate="show">
          <Card className="flex flex-col gap-4 bg-card-alt">
            <div className="flex items-center gap-4">
              <WeightRing weight={o.weight} />
              <div className="min-w-0">
                <h2 className="m-0 break-words text-[16px] font-bold text-fg">{o.title}</h2>
                <Label>{o.goals.length} {o.goals.length === 1 ? "goal" : "goals"}</Label>
              </div>
            </div>
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {o.goals.map((g) => (
                <GoalRow key={g.id} goal={g} mode={mode} item={item} />
              ))}
            </ul>
          </Card>
        </motion.section>
      ))}
      <PacketOutro payload={payload} preview={preview} />
    </div>
  );
}
