/** list_notifications: read them, open them, mark them read. */

import { useState } from "preact/hooks";
import type { NotificationView } from "../../src/modules/mcp/data.js";
import {
  ActionButton, Badge, Button, Card, Footer, Header, Row, Rows, callTool, can, mountCard, openLink, tellAssistant,
  useAction, useCard, useDates, type CardProps,
} from "../lib/index.js";

type Data = { notifications: NotificationView[] };

function Notifications({ data }: CardProps<Data>) {
  const { canWrite, appUrl } = useCard();
  const date = useDates();
  // Marked here rather than refetched: the list usually holds unread ones only, and would empty.
  const [read, setRead] = useState<readonly string[]>([]);
  const isRead = (n: NotificationView) => n.read || read.includes(n.id);
  const unread = data.notifications.filter((n) => !isRead(n));
  const mark = async (ids: string[]) => {
    await callTool("mark_notifications_read", { ids });
    setRead((r) => [...r, ...ids]);
  };
  const markAll = useAction(async () => {
    const n = unread.length;
    await mark(unread.map((x) => x.id));
    void tellAssistant(`Marked ${n} ${n === 1 ? "notification" : "notifications"} read.`);
  });
  const canMark = canWrite && can.callTools();
  const openOnSite = (n: NotificationView) => {
    void openLink(`${appUrl}/n/${n.id}`).catch(() => {});
    if (canMark && !isRead(n)) void mark([n.id]).catch(() => {});
  };
  return (
    <Card>
      <Header title="Notifications" sub={unread.length === 0 ? "Nothing unread." : `${unread.length} unread`} />
      <Rows items={data.notifications} render={(n) => (
        <Row key={n.id} title={n.title} sub={date(n.createdAt)} badge={!isRead(n) && <Badge tone="sky">New</Badge>}
          detail={
            <>
              {n.body && <p>{n.body}</p>}
              {appUrl && can.openLinks() && (
                <div>
                  <Button kind="secondary" size="sm" onClick={() => openOnSite(n)}>Open in eSpace Hubs</Button>
                </div>
              )}
            </>
          } />
      )} />
      {unread.length > 0 && canMark && (
        <Footer>
          <ActionButton action={markAll} doneLabel="All read">Mark all read</ActionButton>
        </Footer>
      )}
    </Card>
  );
}

mountCard<Data>(Notifications, { tool: "list_notifications" });
