/** list_grading_queue: disputed grades to answer, then goals to grade. */

import type { GradingQueueData } from "../../src/modules/mcp/manager-action-views.js";
import { Card, Header, Row, Rows, Saved, Section, TierBadge, mountCard, type CardProps } from "../lib/index.js";
import { AnswerDispute, GradeGoal, useCanManage, useDecided, waited } from "../shared/manager-actions.js";

type ToGrade = GradingQueueData["toGrade"][number];
type Dispute = GradingQueueData["disputes"][number];

const gradeKey = (g: ToGrade) => `grade:${g.user.id}:${g.goal.id}`;
const disputeKey = (d: Dispute) => `dispute:${d.user.id}:${d.goal.id}:${d.gradeId}`;

function Grading({ data }: CardProps<GradingQueueData>) {
  const decided = useDecided();
  const canManage = useCanManage();
  const disputes = data.disputes.filter((d) => !decided.has(disputeKey(d)));
  const toGrade = data.toGrade.filter((g) => !decided.has(gradeKey(g)));
  const total = disputes.length + toGrade.length;
  const counts = [
    disputes.length ? `${disputes.length} disputed` : null,
    toGrade.length ? `${toGrade.length} to grade` : null,
  ].filter(Boolean);
  return (
    <Card>
      <Header title={total === 0 ? "No grades waiting" : "Grades waiting for you"} sub={total === 0 ? "Every goal you judge has a grade." : counts.join(", ")} />
      {decided.last && <Saved title={decided.last} />}
      {disputes.length > 0 && (
        <Section title="They disagreed">
          <Rows items={disputes} render={(d) => (
            <Row
              key={disputeKey(d)}
              title={d.goal.title}
              sub={`${d.user.name}, ${d.period}`}
              badge={<TierBadge tier={d.tier} />}
              defaultOpen={total === 1}
              detail={
                <AnswerDispute userId={d.user.id} goalId={d.goal.id} personName={d.user.name} goalTitle={d.goal.title}
                  current={{ tier: d.tier, note: d.myNote }} dispute={d.theirReason} gradeId={d.gradeId}
                  onDone={(s) => decided.done(disputeKey(d), s)} />
              }
            />
          )} />
        </Section>
      )}
      {toGrade.length > 0 && (
        <Section title={disputes.length > 0 ? "To grade" : undefined}>
          <Rows items={toGrade} render={(g) => (
            <Row
              key={gradeKey(g)}
              title={g.goal.title}
              sub={[g.user.name, g.waitingDays === null ? null : `waiting ${waited(g.waitingDays)}`].filter(Boolean).join(", ")}
              defaultOpen={total === 1}
              detail={(canManage || g.why) && (
                <>
                  {g.why && <p class="row-sub">Why it's yours to judge: {g.why}</p>}
                  <GradeGoal userId={g.user.id} goalId={g.goal.id} personName={g.user.name} goalTitle={g.goal.title}
                    criteria={g.levels} onDone={(s) => decided.done(gradeKey(g), s)} />
                </>
              )}
            />
          )} />
        </Section>
      )}
    </Card>
  );
}

mountCard<GradingQueueData>(Grading, { tool: "list_grading_queue" });
