/** whats_next: what to do now, each with its own next step. */

import type { whatsNext } from "../../src/modules/mcp/views.js";
import { ActionButton, Button, Card, Footer, Header, Row, Rows, askAssistant, callTool, can, mountCard, tellAssistant, useAction, useCard, type CardProps } from "../lib/index.js";

type Data = ReturnType<typeof whatsNext>;
type NextAction = Data["actions"][number];

function WhatsNext({ data }: CardProps<Data>) {
  const { refresh } = useCard();
  const again = useAction(refresh);
  const total = data.actions.length + data.more;
  return (
    <Card>
      <Header
        title={total === 0 ? "You're all caught up" : "What's next"}
        sub={total === 0 ? "No goal needs anything from you right now." : `${total} ${total === 1 ? "thing needs" : "things need"} you`}
      />
      <Rows items={data.actions} render={(a, i) => <Item key={a.goalId ?? i} action={a} />} />
      {can.callTools() && (
        <Footer>
          <Button kind="secondary" size="sm" busy={again.busy} onClick={() => void again.run()}>
            Refresh
          </Button>
        </Footer>
      )}
    </Card>
  );
}

function Item({ action: a }: { action: NextAction }) {
  const { canWrite, refresh } = useCard();
  const markRead = useAction(async () => {
    await callTool("mark_notifications_read", { all: true });
    void tellAssistant("Marked all notifications read.");
    await refresh();
  });
  const open = useAction(() =>
    askAssistant(`Help me with my goal "${a.goalTitle}" (goal_id ${a.goalId}). ${a.message}`),
  );
  if (a.kind === "notifications") {
    return (
      <Row
        title={a.message}
        right={canWrite && can.callTools() && (
          <ActionButton action={markRead} kind="secondary" size="sm" doneLabel="Done">Mark read</ActionButton>
        )}
      />
    );
  }
  return (
    <Row
      title={a.goalTitle}
      sub={a.message}
      right={can.sendMessage() && (
        <ActionButton action={open} kind="secondary" size="sm" label={`Work on ${a.goalTitle}`} doneLabel="Asked">Work on it</ActionButton>
      )}
    />
  );
}

mountCard<Data>(WhatsNext, { tool: "whats_next" });
