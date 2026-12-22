/** open_goal_form: add or edit one goal or objective. */

import { Card, Header, mountCard, type CardProps } from "../lib/index.js";
import { FormView, type FormsResult } from "../shared/form.js";

function GoalFormCard({ data }: CardProps<FormsResult>) {
  const form = data.forms[0]!;
  return (
    <Card>
      <Header title={form.title} sub={form.subtitle} />
      <FormView model={form} heading={false} />
    </Card>
  );
}

mountCard<FormsResult>(GoalFormCard, { tool: "open_goal_form" });
