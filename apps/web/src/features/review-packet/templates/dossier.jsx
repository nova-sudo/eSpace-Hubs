"use client";

import { motion } from "framer-motion";
import { Card, Label } from "@/components/ui";
import { dayLabel, displayedTier, packetGoals } from "../packet-format";
import { useMotionPresets } from "./shared/motion";
import { EvidenceList, GoalFacts, NotYetTracked, PacketSummary, StarredProof } from "./shared/packet-parts";
import { TierSeal } from "./shared/tier-seal";
import { windowSummary } from "./shared/window-state";
import { WeightRing } from "./shared/weight-ring";

function GoalBlock({ goal, mode, item }) {
  const tier = displayedTier(goal);
  const manager = !!goal.managerVerdict?.tier;
  const summary = goal.windows.length ? windowSummary(goal.windows).text : null;
  const evidence = mode === "page" ? goal.evidence : [];
  const reasoning = goal.verdict?.reasoning;
  return (
    <motion.div variants={item} className="flex flex-col gap-1.5 border-t border-line pt-4 first:border-t-0 first:pt-0">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <h3 className="min-w-0 flex-1 basis-48 break-words text-[15px] font-bold text-fg">{goal.title}</h3>
        <TierSeal tier={tier} manager={manager} />
      </div>
      <GoalFacts goal={goal} className="text-[13px]" />
      {summary ? <p className="text-[13px] text-muted-fg">{summary}.</p> : null}
      {reasoning ? <p className="break-words text-[13.5px] leading-relaxed text-fg">{reasoning}</p> : null}
      {goal.managerVerdict?.note ? (
        <p className="break-words text-[13.5px] leading-relaxed text-fg">Manager note: {goal.managerVerdict.note}</p>
      ) : null}
      <EvidenceList items={evidence} className="mt-1" />
    </motion.div>
  );
}

export function Dossier({ payload, mode = "page", submittedAt }) {
  const { reduced, container, item } = useMotionPresets();
  const preview = mode !== "page";
  const all = payload.objectives;
  const objectives = preview ? all.slice(0, 1) : all;
  const untracked = preview ? [] : payload.untracked;
  const goalCount = packetGoals(payload).length;
  const empty = !goalCount && !payload.summary && !payload.starred.length && !payload.untracked.length;
  const submitter = payload?.submitter ?? {};
  const meta = [submitter.department, submitter.level].filter(Boolean).join(" · ");
  const frozen = submittedAt ? dayLabel(submittedAt, true) : null;

  return (
    <Card className="packet-dossier mx-auto flex w-full max-w-[760px] flex-col gap-8 p-6 @xl:p-12" data-mode={mode}>
      <header className="flex flex-col gap-1 border-b border-line pb-6">
        <Label caps>Review packet</Label>
        <h2 className="m-0 break-words text-[28px] font-bold leading-tight text-fg">{submitter.displayName || "Review packet"}</h2>
        {payload?.range?.label ? <p className="text-[14px] text-muted-fg">{payload.range.label}</p> : null}
        {meta ? <p className="text-[13px] text-muted-fg">{meta}</p> : null}
      </header>

      <PacketSummary text={payload.summary} preview={preview} />

      {empty ? <p className="text-[13px] text-muted-fg">There is nothing in this packet yet.</p> : null}
      {goalCount ? (
        <motion.div
          variants={container}
          initial={reduced ? false : "hidden"}
          whileInView="show"
          viewport={{ once: true, amount: 0.1 }}
          className="flex flex-col gap-10"
        >
          {objectives.map((o) => (
            <motion.section key={o.id} variants={item} className="flex flex-col gap-4">
              <div className="flex items-center justify-between gap-3">
                <h2 className="min-w-0 break-words text-[18px] font-bold text-fg">
                  {o.title}
                </h2>
                <WeightRing weight={o.weight} size={44} />
              </div>
              <motion.div variants={container} className="flex flex-col gap-4">
                {(o.goals ?? []).map((g) => (
                  <GoalBlock key={g.id} goal={g} mode={mode} item={item} />
                ))}
              </motion.div>
            </motion.section>
          ))}
        </motion.div>
      ) : null}

      <StarredProof items={payload.starred} preview={preview} />
      <NotYetTracked items={untracked} />

      <footer className="border-t border-line pt-4">
        <p className="text-[12px] text-muted-fg">{frozen ? `Frozen on ${frozen} · ` : ""}eSpace Hubs</p>
      </footer>
    </Card>
  );
}
