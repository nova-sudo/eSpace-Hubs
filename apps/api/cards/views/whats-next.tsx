/** whats_next: what to do now, each with its own next step. */

import { GOAL_STATUS } from "@espace-devhub/shared/goal-specs";
import type { whatsNext } from "../../src/modules/mcp/views.js";
import {
  ActionButton, Card, Header, Row, Rows, callTool, can, mountCard, tellAssistant, useAction,
  useCard, useViews, type CardProps,
} from "../lib/index.js";
import { GoalActions, GoalView } from "../shared/goal-view.js";

type Data = ReturnType<typeof whatsNext>;
type NextAction = Data["actions"][number];

function WhatsNext({ data }: CardProps<Data>) {
  const { view, open, back } = useViews<string | null>(null);
  if (view) return <GoalView goalId={view} onBack={back} />;
  const total = data.actions.length + data.more;
  return (
    <Card>
      <Header
        title={total === 0 ? "You're all caught up" : "What's next"}
        sub={total === 0 ? "No goal needs anything from you right now." : `${total} ${total === 1 ? "thing needs" : "things need"} you`}
      />
      <Rows items={data.actions} render={(a, i) =>
        a.goalId ? <GoalItem key={a.goalId} action={a} goalId={a.goalId} open={open} /> : <Unread key={i} message={a.message} />
      } />
    </Card>
  );
}

function GoalItem({ action: a, goalId, open }: { action: NextAction; goalId: string; open: (id: string) => void }) {
  // What a half-set-up tracker needs varies, so its detail explains instead.
  // An automatic goal has nothing to log.
  const hasButton = a.status !== GOAL_STATUS.NEEDS_SETUP && !a.automatic;
  const title = a.goalTitle ?? "Untitled goal";
  return (
    <Row
      title={title}
      sub={a.message}
      onOpen={can.callTools() ? () => open(goalId) : undefined}
      right={hasButton && (
        <GoalActions goal={{ id: goalId, title }} hasTracker={a.status !== GOAL_STATUS.UNCLASSIFIED} size="sm" kind="secondary" />
      )}
    />
  );
}

function Unread({ message }: { message: string }) {
  const { canWrite, refresh } = useCard();
  const markRead = useAction(async () => {
    await callTool("mark_notifications_read", { all: true });
    void tellAssistant("Marked all notifications read.");
    await refresh();
  });
  return (
    <Row title={message} right={canWrite && can.callTools() && (
      <ActionButton action={markRead} kind="secondary" size="sm" doneLabel="Done">Mark read</ActionButton>
    )} />
  );
}

mountCard<Data>(WhatsNext, { tool: "whats_next" });
