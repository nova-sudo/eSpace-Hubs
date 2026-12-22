/** open_process: a guided process, step by step, or the list of them. */

import { useEffect, useState } from "preact/hooks";
import type { ProcessId, ProcessResult, ProcessStep, StepId } from "../../src/modules/mcp/process-model.js";
import { callTool, mountCard, type CardProps } from "../lib/index.js";
import { ChooseTools, SignIn, TestTools } from "../shared/process/connect.js";
import { LogOwed, MatchGoals, PickWork, SayImpact } from "../shared/process/evidence.js";
import { ProcessCard, ProcessList, type StepProps } from "../shared/process/frame.js";
import { AddGoals, AnswerQuestions, ReviewPlan, SetUpTrackers } from "../shared/process/goals.js";
import { ChooseTargets, ReviewActions, WorkThrough } from "../shared/process/plan.js";

const STEPS: Record<StepId, (props: StepProps) => preact.JSX.Element | null> = {
  choose: ChooseTools,
  sign_in: SignIn,
  check: TestTools,
  add: AddGoals,
  review: ReviewPlan,
  trackers: SetUpTrackers,
  questions: AnswerQuestions,
  log: LogOwed,
  pick: PickWork,
  match: MatchGoals,
  impact: SayImpact,
  targets: ChooseTargets,
  actions: ReviewActions,
  work: WorkThrough,
};

function Process({ data: first }: CardProps<ProcessResult>) {
  const [data, setData] = useState(first);
  useEffect(() => setData(first), [first]);
  const load = async (process?: ProcessId) => {
    const next = await callTool<ProcessResult>("open_process", process ? { process } : {});
    setData(next);
    return next;
  };
  const p = data.process;
  if (!p) return <ProcessList heading={data.heading} processes={data.processes} onOpen={load} />;
  return (
    <ProcessCard key={p.id} process={p} onBack={() => setData({ ...data, process: null })}
      onOpen={(id) => void load(id).catch(() => {})}
      onReload={async () => (await load(p.id)).process!}
      renderStep={(step: ProcessStep, props) => {
        const Body = STEPS[step.id];
        return <Body key={step.id} {...props} />;
      }} />
  );
}

mountCard<ProcessResult>(Process, { tool: "open_process" });
