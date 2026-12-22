/** open_tracker_setup: choose, preview and save a tracker per goal. */

import { Card, Header, mountCard, type CardProps } from "../lib/index.js";
import type { FormsResult } from "../shared/form.js";
import { FormList } from "../shared/form-list.js";

type Data = FormsResult & { more: number };

function TrackerSetup({ data }: CardProps<Data>) {
  const n = data.forms.length + data.more;
  return (
    <Card>
      {data.forms.length !== 1 && (
        <Header title={data.heading} sub={n > 0 ? `${n} goals have none yet` : undefined} />
      )}
      {data.forms.length > 0 && <FormList forms={data.forms} />}
    </Card>
  );
}

mountCard<Data>(TrackerSetup, { tool: "open_tracker_setup" });
