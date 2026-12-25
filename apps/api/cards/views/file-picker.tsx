/** open_file_picker: attach a file to a plan's period. */

import { Card, mountCard, type CardProps } from "../lib/index.js";
import { FormView, type FormsResult } from "../shared/form.js";

function FilePicker({ data }: CardProps<FormsResult>) {
  return <Card>{data.forms.map((form) => <FormView key={form.goalId} model={form} />)}</Card>;
}

mountCard<FormsResult>(FilePicker, { tool: "open_file_picker" });
