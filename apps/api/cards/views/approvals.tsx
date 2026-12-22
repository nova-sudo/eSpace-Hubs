/** list_approvals: trackers waiting for the manager, each decided in place. */

import type { ApprovalsData } from "../../src/modules/mcp/manager-action-views.js";
import { Card, Header, Row, Rows, Saved, mountCard, type CardProps } from "../lib/index.js";
import { ApprovalReview, useDecided, waited, type Approval } from "../shared/manager-actions.js";

const keyOf = (a: Approval) => `${a.user.id}:${a.goal.id}:${a.submittedAt}`;

function Approvals({ data }: CardProps<ApprovalsData>) {
  const decided = useDecided();
  const items = data.approvals.filter((a) => !decided.has(keyOf(a)));
  return (
    <Card>
      <Header
        title={items.length === 0 ? "No trackers to approve" : "Trackers to approve"}
        sub={items.length === 0 ? "Nothing is waiting for you." : `${items.length} waiting for you`}
      />
      {decided.last && <Saved title={decided.last} />}
      <Rows items={items} render={(a) => (
        <Row
          key={keyOf(a)}
          title={a.goal.title}
          sub={[a.user.name, a.waitingDays === null ? null : `waiting ${waited(a.waitingDays)}`].filter(Boolean).join(", ")}
          defaultOpen={items.length === 1}
          detail={<ApprovalReview item={a} onDone={(s) => decided.done(keyOf(a), s)} />}
        />
      )} />
    </Card>
  );
}

mountCard<ApprovalsData>(Approvals, { tool: "list_approvals" });
