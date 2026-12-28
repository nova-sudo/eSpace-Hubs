"use client";

/** Goals against the months of the year. A cell opens what is in it, and what was missed can be logged from there. */

import { useLayoutEffect, useRef, useState } from "react";
import { Check, Minus } from "lucide-react";
import { Badge, Button, Card } from "@/components/ui";
import { cn } from "@/lib/cn";
import { GoalLink } from "./goal-link";
import { InlineForm } from "./inline-form";
import { FOCUS, PLAIN_FILL } from "./tones";

const STATE = {
  good: { fill: "bg-mint text-mint-ink", tone: "mint", word: "Done", icon: Check },
  part: { fill: "bg-lemon text-lemon-ink", tone: "lemon", word: "Partly done" },
  missed: { fill: "bg-peach text-peach-ink", tone: "peach", word: "Missed or short of target", icon: Minus },
  open: { fill: "bg-card text-fg shadow-[inset_0_0_0_1.5px_var(--muted-fg)]", tone: "neutral", word: "Open now" },
  read: { fill: "bg-sky text-sky-ink", tone: "sky", word: "Measured" },
  none: { fill: PLAIN_FILL, tone: "neutral", word: "Nothing here" },
  ahead: { fill: "bg-transparent text-muted-fg shadow-[inset_0_0_0_1px_var(--line)]", tone: "neutral", word: "Still to come" },
};
const FULL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** The cell worth opening first: the newest miss, else what is open, else the newest with something in it. */
function firstCell(rows) {
  for (const wanted of [["missed", "part"], ["open"], ["good", "read"]]) {
    for (let m = 11; m >= 0; m--) {
      const r = rows.findIndex((row) => wanted.includes(row.cells[m].state));
      if (r >= 0) return { r, m };
    }
  }
  return null;
}

export function GoalYear({ id, year, columns, now, rows, onSay }) {
  const [at, setAt] = useState(() => firstCell(rows));
  const [form, setForm] = useState(null);
  const [saved, setSaved] = useState([]);
  // On a narrow screen the table scrolls: it starts at the cell the detail is about.
  const table = useRef(null);
  useLayoutEffect(() => {
    const box = table.current;
    const cell = box?.querySelector("[aria-pressed=true]");
    if (cell) box.scrollLeft += cell.getBoundingClientRect().right - box.getBoundingClientRect().right + 48;
  }, []);
  const cell = at && rows[at.r].cells[at.m];
  const states = Object.keys(STATE).filter((s) => s !== "none" && s !== "ahead" && rows.some((r) => r.cells.some((c) => c.state === s)));
  const key = at && `${rows[at.r].id}:${at.m}`;
  return (
    <div className="@container">
      <Card padding={20}>
        <div className="grid gap-6 @min-[940px]:grid-cols-[minmax(0,1fr)_240px]">
          <div className="min-w-0">
            <div ref={table} className="-mr-5 overflow-x-auto pb-1 pr-5 pt-1">
              <table className="w-full min-w-[640px] border-separate border-spacing-[3px] text-left">
                <caption className="sr-only">Goals by month, {year}</caption>
                <thead>
                  <tr>
                    <th scope="col" className="sticky left-0 z-[1] w-[28%] min-w-[140px] bg-card pb-1 text-[12px] font-semibold text-muted-fg">Goal</th>
                    {columns.map((c, m) => (
                      <th key={c} scope="col" className={cn("pb-1 text-center text-[11.5px] font-semibold text-muted-fg", m === now && "font-extrabold text-fg")}>
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, r) => (
                    <tr key={row.id}>
                      <th scope="row" className="sticky left-0 z-[1] bg-card pr-3 text-[13px] font-semibold leading-[1.3]">
                        <GoalLink id={row.id}>
                          <span className="line-clamp-2">{row.title}</span>
                        </GoalLink>
                      </th>
                      {row.cells.map((c, m) => {
                        const s = STATE[c.state];
                        const picked = at?.r === r && at.m === m;
                        const Icon = c.text ? null : s.icon;
                        return (
                          <td key={m} className="p-0">
                            <button
                              type="button"
                              aria-pressed={picked}
                              aria-label={`${row.title}, ${FULL[m]}: ${s.word}${c.text ? `, ${c.text}` : ""}`}
                              disabled={c.lines.length === 0}
                              onClick={() => {
                                setAt({ r, m });
                                setForm(null);
                              }}
                              className={cn("flex h-9 w-full items-center justify-center rounded-[8px] text-[11.5px] font-bold tabular-nums enabled:hover:opacity-80", FOCUS, s.fill, c.state === "none" && "opacity-60", picked && "shadow-[0_0_0_2px_var(--card),0_0_0_4px_var(--ink)]")}
                            >
                              {Icon ? <Icon size={14} strokeWidth={2.5} aria-hidden="true" /> : c.text}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul aria-label="What the colours mean" className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-[12.5px] text-muted-fg">
              {states.map((s) => (
                <li key={s} className="flex items-center gap-1.5">
                  <span aria-hidden="true" className={cn("h-3.5 w-3.5 rounded-[4px]", STATE[s].fill)} />
                  {STATE[s].word}
                </li>
              ))}
            </ul>
          </div>
          {cell ? (
            <div aria-live="polite" className="@max-[939px]:border-t @max-[939px]:border-line @max-[939px]:pt-5">
              <Badge tone={STATE[cell.state].tone}>{STATE[cell.state].word}</Badge>
              <h4 className="mt-2.5 text-[17px] font-extrabold leading-tight tracking-[-0.01em]">
                {FULL[at.m]} {year}
              </h4>
              <p className="mt-1 text-[13px] leading-[1.45] text-muted-fg">{rows[at.r].title}</p>
              <ul className="mt-3 flex max-h-[180px] flex-col gap-1 overflow-y-auto text-[13px]">
                {cell.lines.map((l, i) => (
                  <li key={i}>{l}</li>
                ))}
              </ul>
              {saved.includes(key) ? (
                <Badge tone="mint" className="mt-4">Saved just now</Badge>
              ) : cell.log ? (
                <Button size="sm" className="mt-4 max-sm:h-[44px]" aria-expanded={Boolean(form)} onClick={() => setForm(form ? null : { tool: "open_check_in", args: { goal_id: rows[at.r].id, ...cell.log } })}>
                  Log it
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>
      </Card>
      {form ? (
        <div className="mt-4">
          <InlineForm id={`${id}:${key}`} title={`${rows[at.r].title}, ${FULL[at.m]}`} form={form} onSay={onSay} onSaved={() => setSaved((s) => [...s, key])} onClose={() => setForm(null)} />
        </div>
      ) : null}
    </div>
  );
}
