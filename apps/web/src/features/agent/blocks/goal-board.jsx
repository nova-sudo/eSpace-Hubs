"use client";

/** Goals sorted by what each one needs. Logging and setting up open under the board, on the spot. */

import { useState } from "react";
import { Badge, Button, Card } from "@/components/ui";
import { cn } from "@/lib/cn";
import { GoalLink } from "./goal-link";
import { InlineForm } from "./inline-form";
import { TONES } from "./tones";

const CHIP = { logged: "bg-mint text-mint-ink", missed: "bg-peach text-peach-ink", open: "bg-lemon text-lemon-ink" };
const CHIP_WORD = { logged: "logged", missed: "missed", open: "open" };
/** A long column shows this many until it is opened. */
const SHOWN = 4;

function Goal({ goal, saved, open, onOpen, onSay, disabled }) {
  const { action } = goal;
  const press = () => (action.form ? onOpen(goal) : onSay(action.ask));
  return (
    <li className="border-t border-line py-4 first:border-0 first:pt-0 last:pb-0">
      <GoalLink id={goal.id} className="text-[14px] font-bold leading-[1.35]">
        {goal.title}
      </GoalLink>
      {goal.value || goal.weight ? (
        <p className="mt-1.5 flex flex-wrap items-baseline gap-x-2">
          {goal.value ? <span className="text-[21px] font-extrabold leading-none tracking-[-0.02em] tabular-nums">{goal.value}</span> : null}
          {goal.weight ? <span className="text-[12.5px] text-muted-fg">weighs {goal.weight}%</span> : null}
        </p>
      ) : null}
      <p className={cn("mt-1.5 text-[13px] leading-[1.45] text-muted-fg", goal.tone && ["behind", "waiting"].includes(goal.tone) && TONES[goal.tone].text)}>{goal.why}</p>
      {goal.periods.length ? (
        <ul aria-label="Latest periods" className="mt-2.5 flex flex-wrap gap-1">
          {goal.periods.map((p, i) => (
            <li key={i} title={`${p.label}: ${CHIP_WORD[p.state]}`} className={cn("rounded-[6px] px-1.5 py-1 text-[11.5px] font-bold leading-none", CHIP[p.state])}>
              {p.label}
              <span className="sr-only">: {CHIP_WORD[p.state]}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {saved ? (
        <Badge tone="mint" className="mt-3">Saved just now</Badge>
      ) : action ? (
        <Button size="sm" variant={action.form ? "ink" : "soft"} className="mt-3 max-sm:h-[44px]" aria-expanded={action.form ? open : undefined} disabled={!action.form && disabled} onClick={press}>
          {action.label}
        </Button>
      ) : null}
    </li>
  );
}

function Column({ column, ...rest }) {
  const [all, setAll] = useState(false);
  const { goals } = column;
  const shown = all ? goals : goals.slice(0, SHOWN);
  return (
    <Card padding={20}>
      <h4 className="text-[16px] font-extrabold leading-tight tracking-[-0.01em]">
        {column.title} <span className="font-semibold tabular-nums text-muted-fg">{goals.length}</span>
      </h4>
      <p className="mb-4 mt-0.5 text-[12.5px] text-muted-fg">{column.line}</p>
      <ul>
        {shown.map((g) => (
          <Goal key={g.id} goal={g} saved={rest.saved.includes(g.id)} open={rest.openId === g.id} onOpen={rest.onOpen} onSay={rest.onSay} disabled={rest.disabled} />
        ))}
      </ul>
      {goals.length > SHOWN ? (
        <Button size="sm" variant="soft" className="mt-4 max-sm:h-[44px]" aria-expanded={all} onClick={() => setAll((v) => !v)}>
          {all ? "Show fewer" : `Show ${goals.length - SHOWN} more`}
        </Button>
      ) : null}
    </Card>
  );
}

export function GoalBoard({ id, columns, onSay, disabled }) {
  const [open, setOpen] = useState(null);
  const [saved, setSaved] = useState([]);
  const used = columns.filter((c) => c.goals.length > 0);
  return (
    <div className="@container">
      <div className="grid grid-cols-1 items-start gap-4 @min-[520px]:grid-cols-2 @min-[960px]:grid-cols-[repeat(auto-fit,minmax(220px,1fr))]">
        {used.map((c) => (
          <Column key={c.key} column={c} openId={open?.id} onOpen={(g) => setOpen(open?.id === g.id ? null : g)} saved={saved} onSay={onSay} disabled={disabled} />
        ))}
      </div>
      {open ? (
        <div className="mt-4">
          <InlineForm
            id={`${id}:${open.id}`}
            title={open.title}
            form={open.action.form}
            onSay={onSay}
            onSaved={() => setSaved((s) => [...s, open.id])}
            onClose={() => setOpen(null)}
          />
        </div>
      ) : null}
    </div>
  );
}
