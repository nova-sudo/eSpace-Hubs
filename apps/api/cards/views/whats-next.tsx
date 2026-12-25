/** whats_next: what to do now, each with its own next step. */

import { GOAL_STATUS } from "@espace-devhub/shared/goal-specs";
import type { ActionGroup, whatsNext } from "../../src/modules/mcp/views.js";
import {
  ActionButton, Badge, Button, Card, Header, Row, Rows, Section, callTool, can, mountCard, tellAssistant, useAction,
  useCard, useViews, type CardProps,
} from "../lib/index.js";
import { GoalActions, GoalView } from "../shared/goal-view.js";

type Full = ReturnType<typeof whatsNext>;
/** A chat reopened from before the groups existed replays actions without one. */
type NextAction = Omit<Full["actions"][number], "group"> & { group?: ActionGroup };
type Data = { actions: NextAction[]; more: number; groups?: Partial<Full["groups"]>; plan?: Full["plan"] };

const GROUPS: ReadonlyArray<{ id: ActionGroup; title: string }> = [
  { id: "plan", title: "In your plan" },
  { id: "overdue", title: "Overdue" },
  { id: "due_soon", title: "Due soon" },
  { id: "other", title: "Other" },
];

function WhatsNext({ data }: CardProps<Data>) {
  const { view, open, back } = useViews<string | null>(null);
  if (view) return <GoalView goalId={view} onBack={back} />;
  const total = data.actions.length + data.more;
  const { overdue = 0, due_soon = 0 } = data.groups ?? {};
  const late = overdue + (data.plan?.late ?? 0);
  const title = late > 0 ? `${late} overdue`
    : due_soon > 0 ? `${due_soon} due soon`
    : total === 0 ? "You're all caught up" : "What's next";
  const shown = GROUPS
    .map((g) => ({ ...g, items: data.actions.filter((a) => (a.group ?? "other") === g.id) }))
    .filter((g) => g.items.length > 0);
  return (
    <Card>
      <Header title={title}
        sub={total === 0 ? "No goal needs anything from you right now." : `${total} ${total === 1 ? "thing" : "things"} to look at`} />
      {shown.map(({ items, ...g }) => {
        const [first, ...rest] = items;
        const lead = g.id === "overdue" && first?.goalId ? first : null;
        return (
          <Section key={g.id} title={shown.length > 1 ? g.title : undefined}>
            {lead && <Lead action={lead} goalId={lead.goalId!} open={open} />}
            <Rows items={lead ? rest : items} render={(a, i) =>
              a.actionId ? <PlanItem key={a.actionId} action={a} id={a.actionId} />
              : a.goalId ? <GoalItem key={a.goalId} action={a} goalId={a.goalId} open={open} /> : <Unread key={i} message={a.message} />
            } />
          </Section>
        );
      })}
    </Card>
  );
}

interface ItemProps {
  action: NextAction;
  goalId: string;
  open: (id: string) => void;
}

/** The most pressing overdue goal, with the card's one main button. */
function Lead({ action: a, goalId, open }: ItemProps) {
  return (
    <div class="callout t-peach">
      <div>
        <strong class="row-title">{a.goalTitle ?? "Untitled goal"}</strong>
        <span class="row-sub">{a.message}</span>
      </div>
      <ItemButton action={a} goalId={goalId} open={open} kind="primary" />
    </div>
  );
}

function GoalItem({ action: a, goalId, open }: ItemProps) {
  return (
    <Row
      title={a.goalTitle ?? "Untitled goal"}
      sub={a.message}
      onOpen={can.callTools() ? () => open(goalId) : undefined}
      right={<ItemButton action={a} goalId={goalId} open={open} kind="secondary" />}
    />
  );
}

/** One action of the completion plan, ticked off here. */
function PlanItem({ action: a, id }: { action: NextAction; id: string }) {
  const { canWrite, refresh } = useCard();
  const tick = useAction(async () => {
    await callTool("tick_plan_action", { action_id: id, done: true });
    void tellAssistant(`Finished the plan action "${a.actionTitle}".`);
    await refresh();
  });
  return (
    <Row
      title={a.actionTitle ?? "Untitled action"}
      sub={[a.goalTitle, a.message].filter(Boolean).join(". ")}
      badge={a.late && <Badge tone="peach">Late</Badge>}
      right={canWrite && can.callTools() && (
        <ActionButton action={tick} kind="secondary" size="sm" doneLabel="Done">Mark done</ActionButton>
      )}
    />
  );
}

function ItemButton({ action: a, goalId, open, kind }: ItemProps & { kind: "primary" | "secondary" }) {
  const { canWrite } = useCard();
  const title = a.goalTitle ?? "Untitled goal";
  const size = kind === "secondary" ? "sm" : undefined;
  const openIt = can.callTools() && (
    <Button kind={kind} size={size} label={`${a.missing ? "See what's missing" : "Open"}: ${title}`} onClick={() => open(goalId)}>
      {a.missing && kind === "primary" ? "See what's missing" : "Open"}
    </Button>
  );
  // An automatic goal has nothing to log.
  // What a half-set-up tracker needs varies, so its detail explains instead.
  if (a.automatic || a.status === GOAL_STATUS.NEEDS_SETUP) return kind === "primary" ? <>{openIt}</> : null;
  // The main block isn't a link itself, so a reader still needs a way in.
  if (!canWrite && kind === "primary") return <>{openIt}</>;
  // A plain Log is for today, which leaves a missed period missing: the goal has a Log for each one.
  // Behind with nothing missing means graded Not achieved: logging isn't the fix, the reason is.
  if (a.missing || (a.group && a.status === GOAL_STATUS.BEHIND)) return <>{openIt}</>;
  return <GoalActions goal={{ id: goalId, title }} hasTracker={a.status !== GOAL_STATUS.UNCLASSIFIED} size={size} kind={kind} />;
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
