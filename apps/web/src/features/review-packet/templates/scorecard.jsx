"use client";

import { motion } from "framer-motion";
import { Card, Label } from "@/components/ui";
import { displayedTier, packetGoals } from "../packet-format";
import { CountUp } from "./shared/count-up";
import { useMotionPresets } from "./shared/motion";
import { EmptyPacket, EvidenceDetails, GoalFacts, PacketIntro, PacketOutro } from "./shared/packet-parts";
import { TierChip } from "./shared/tier-chip";
import { WeightRing } from "./shared/weight-ring";

const TIER_STATS = [
  { key: "notAchieved", label: "Not achieved", tone: "peach" },
  { key: "achieved", label: "Achieved", tone: "mint" },
  { key: "overAchieved", label: "Over achieved", tone: "sky" },
  { key: "roleModel", label: "Role model", tone: "lav" },
];

function GoalRow({ goal, mode, item }) {
  return (
    <motion.li variants={item} className="flex flex-col gap-2 rounded-[var(--radius-lg)] bg-card px-4 py-3">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1 basis-48">
          <p className="m-0 break-words text-[14px] font-semibold text-fg">{goal.title}</p>
          <GoalFacts goal={goal} />
        </div>
        <TierChip tier={displayedTier(goal)} manager={!!goal.managerVerdict?.tier} />
      </div>
      {mode === "page" ? <EvidenceDetails items={goal.evidence} /> : null}
    </motion.li>
  );
}

export function Scorecard({ payload, mode = "page" }) {
  const { reduced, container, item } = useMotionPresets();
  const preview = mode === "preview";
  const all = payload.objectives;
  const totals = payload.totals ?? { goals: 0, tracked: 0, byTier: {} };
  const goalCount = packetGoals(payload).length;
  if (!goalCount && !payload.summary && !payload.starred.length && !payload.untracked.length) return <EmptyPacket />;

  const objectives = preview ? all.slice(0, 1) : all;
  const initial = reduced ? false : "hidden";

  return (
    <div className="flex flex-col gap-4" data-mode={mode}>
      <PacketIntro payload={payload} preview={preview} />
      {goalCount ? (
      <motion.div variants={container} initial={initial} animate="show" className="grid grid-cols-2 gap-2 @xl:grid-cols-3 @4xl:grid-cols-6">
        <motion.div variants={item}>
          <Card padding={16} className="h-full">
            <Label>Goals</Label>
            <p className="mt-1 text-[28px] font-extrabold leading-none text-fg"><CountUp value={totals.goals} /></p>
          </Card>
        </motion.div>
        <motion.div variants={item}>
          <Card padding={16} className="h-full">
            <Label>Tracked</Label>
            <p className="mt-1 text-[28px] font-extrabold leading-none text-fg"><CountUp value={totals.tracked} /></p>
          </Card>
        </motion.div>
        {TIER_STATS.map((t) => (
          <motion.div key={t.key} variants={item}>
            <Card tone={t.tone} padding={16} className="h-full">
              <span className="text-[12px] font-semibold">{t.label}</span>
              <p className="mt-1 text-[28px] font-extrabold leading-none"><CountUp value={totals.byTier?.[t.key] ?? 0} /></p>
            </Card>
          </motion.div>
        ))}
      </motion.div>
      ) : null}

      {objectives.map((o) => (
        <motion.section key={o.id} variants={container} initial={initial} animate="show">
          <Card className="flex flex-col gap-4 bg-card-alt">
            <div className="flex items-center gap-4">
              <WeightRing weight={o.weight} />
              <div className="min-w-0">
                <h2 className="break-words text-[16px] font-bold text-fg">{o.title}</h2>
                <Label>{(o.goals?.length ?? 0)} {(o.goals?.length ?? 0) === 1 ? "goal" : "goals"}</Label>
              </div>
            </div>
            <ul className="flex flex-col gap-2">
              {(o.goals ?? []).map((g) => (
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
