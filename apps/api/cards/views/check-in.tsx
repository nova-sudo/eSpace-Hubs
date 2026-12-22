/** open_check_in: log everything that is owed, one form per goal. */

import { useState } from "preact/hooks";
import type { FormModel } from "../../src/modules/mcp/form-model.js";
import { Button, Card, Header, Row, Rows, Section, ToolView, can, mountCard, useCard, useViews, type CardProps } from "../lib/index.js";
import { formKey, type FormsResult } from "../shared/form.js";
import { FormList } from "../shared/form-list.js";

interface Data {
  heading: string;
  forms: FormModel[];
  cantLog: Array<{ goalId: string | null; goal: string; why: string | null }>;
  noTracker: Array<{ goalId: string; goal: string }>;
  more: number;
}

function CheckIn({ data, input }: CardProps<Data, { goal_id?: string }>) {
  const { canWrite } = useCard();
  const views = useViews<{ goalId: string; goal: string } | null>(null);
  const setup = views.view;
  const [saved, setSaved] = useState<ReadonlySet<string>>(new Set());
  const n = new Set(data.forms.filter((f) => !saved.has(formKey(f))).map((f) => f.goalId)).size;
  const single = Boolean(input.goal_id);
  // The list stays mounted under a setup view, so entered values survive the trip.
  return (
    <Card>
      {setup && (
        <>
          <Header title={setup.goal} sub="Set up a tracker" onBack={views.back} />
          <ToolView<FormsResult> tool="open_tracker_setup" args={{ goal_id: setup.goalId }}>
            {(d) => <FormList forms={d.forms.map((f) => ({ ...f, title: "", subtitle: null }))} />}
          </ToolView>
        </>
      )}
      <div class="stack" hidden={setup !== null}>
        {!single && (
          <Header title={data.heading} sub={n > 0 ? `${n} ${n === 1 ? "goal needs" : "goals need"} you${data.more > 0 ? `, and ${data.more} more after these` : ""}` : saved.size > 0 ? "Everything here is saved" : undefined} />
        )}
        {data.forms.length > 0 && <FormList forms={data.forms} onSaved={(f) => setSaved((s) => new Set(s).add(formKey(f)))} />}
        {data.noTracker.length > 0 && (
          <Section title="No tracker yet">
            <Rows items={data.noTracker} render={(g) => (
              <Row key={g.goalId} title={g.goal} right={canWrite && can.callTools() && (
                <Button kind="secondary" size="sm" label={`Set up a tracker for ${g.goal}`} onClick={() => views.open(g)}>Set up</Button>
              )} />
            )} />
          </Section>
        )}
        {data.cantLog.length > 0 && (
          <Section title="Nothing for you to log">
            <Rows items={data.cantLog} initial={3} render={(g, i) => <Row key={g.goalId ?? i} title={g.goal} sub={g.why} />} />
          </Section>
        )}
      </div>
    </Card>
  );
}

mountCard<Data, { goal_id?: string }>(CheckIn, { tool: "open_check_in" });
