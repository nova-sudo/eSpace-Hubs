/** list_claims_to_confirm: what reports say about goals the app measures, each with a yes or no. */

import type { ClaimsData } from "../../src/modules/mcp/manager-action-views.js";
import { Card, Header, Row, Rows, Saved, mountCard, type CardProps } from "../lib/index.js";
import { AnswerClaim, useDecided, waited } from "../shared/manager-actions.js";

function Claims({ data }: CardProps<ClaimsData>) {
  const decided = useDecided();
  const open = data.claims.filter((c) => !decided.has(c.id));
  return (
    <Card>
      <Header
        title={open.length === 0 ? "Nothing to confirm" : "Waiting for you to confirm"}
        sub={open.length === 0 ? "Nobody on your team is waiting on a claim." : "The app can't measure these. They count once you confirm them."}
      />
      {decided.last && <Saved title={decided.last} />}
      <Rows items={open} render={(c) => (
        <Row
          key={c.id}
          title={c.kind === "explanation" ? `About the number: ${c.goal.title}` : c.about}
          sub={[c.user.name, c.kind === "explanation" ? null : c.goal.title, waited(c.waitingDays) && `waiting ${waited(c.waitingDays)}`].filter(Boolean).join(", ")}
          defaultOpen={open.length === 1}
          detail={<AnswerClaim claim={c} onDone={(s) => decided.done(c.id, s)} />}
        />
      )} />
    </Card>
  );
}

mountCard<ClaimsData>(Claims, { tool: "list_claims_to_confirm" });
