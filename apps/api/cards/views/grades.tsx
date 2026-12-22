/** my_grades: the manager's grades, with "Seen" and "I disagree" in place. */

import { useState } from "preact/hooks";
import type { gradesView } from "../../src/modules/mcp/review-tools.js";
import {
  Badge, Card, Header, Row, Rows, Section, TierBadge, can, mountCard, useCard, useDates, type CardProps,
} from "../lib/index.js";
import { GradeAnswer } from "../shared/grade-answer.js";

type Data = ReturnType<typeof gradesView>;
type Grade = Data["grades"][number];
type Ack = { at: string; disagree: boolean; note: string } | null;
type Past = { tier: string; note: string; gradedAt: string; periodKey: string };

function Grades({ data }: CardProps<Data>) {
  const date = useDates();
  const { grades } = data;
  const [answered, setAnswered] = useState<ReadonlySet<string>>(new Set());
  const waiting = grades.filter((g) => !g.ack && !answered.has(g.goalId)).length;
  const history = ((data.history ?? []) as Past[]).slice(0, -1).reverse();
  if (grades.length === 0) {
    return (
      <Card>
        <Header title="No grades yet" sub="Your manager hasn't graded this yet." />
      </Card>
    );
  }
  // Unanswered first; the order holds while the card is open so rows don't jump.
  const rows = [...grades].sort((a, b) => Number(!!a.ack) - Number(!!b.ack) || b.gradedAt.localeCompare(a.gradedAt));
  return (
    <Card>
      <Header title="Your manager's grades"
        sub={waiting === 0 ? "You've answered every grade." : `${waiting} ${waiting === 1 ? "is" : "are"} waiting for your answer`} />
      <Rows items={rows} render={(g) => <GradeRow key={g.goalId} grade={g} open={rows.length === 1}
        onAnswered={() => setAnswered((s) => new Set(s).add(g.goalId))} />} />
      {history.length > 0 && (
        <Section title="Earlier grades">
          <Rows items={history} initial={3} render={(h, i) => (
            <Row key={i} title={date(h.gradedAt)} sub={h.note} badge={<TierBadge tier={h.tier} />} />
          )} />
        </Section>
      )}
    </Card>
  );
}

function GradeRow({ grade: g, open, onAnswered }: { grade: Grade; open: boolean; onAnswered: () => void }) {
  const { canWrite } = useCard();
  const date = useDates();
  const ack = g.ack as Ack;
  const title = g.title ?? "A goal you no longer have";
  return (
    <Row title={title} sub={[g.gradedBy, date(g.gradedAt)].filter(Boolean).join(", ")} badge={<TierBadge tier={g.tier} />} defaultOpen={open}
      detail={
        <>
          {g.note ? <p>{g.note}</p> : <p class="sub">No note with this grade.</p>}
          {ack ? (
            <div>
              <Badge tone={ack.disagree ? "peach" : "mint"}>{ack.disagree ? "You disagreed" : "Seen"}</Badge>
              {ack.disagree && ack.note && <p class="sub">{ack.note}</p>}
            </div>
          ) : (
            canWrite && can.callTools() && g.title !== null && <GradeAnswer goal={{ id: g.goalId, title }} onSaved={onAnswered} />
          )}
        </>
      } />
  );
}

mountCard<Data>(Grades, { tool: "my_grades" });
