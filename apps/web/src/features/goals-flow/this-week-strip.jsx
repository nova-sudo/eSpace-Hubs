"use client";

/**
 * "This week" at the top of Home: the few things that need the person, worst
 * first (this-week.js). A plain count is logged from here with one tap; the
 * rest opens where it is done. Beside the map it is one line between the
 * corners of the window (`WeekPill`), which opens the list; above the goals on
 * a narrow screen it is the list itself (`ThisWeekStrip`).
 */

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronRight } from "lucide-react";
import { toast } from "sonner";
import { Button, Card, Loader } from "@/components/ui";
import { useSaveEntry } from "@/features/goal-editors";
import { removeEntry } from "@/features/goal-inputs";
import { cn } from "@/lib/cn";
import { useDismiss } from "./use-dismiss";
import { useTodoTarget } from "./use-home-todo";

const DOT = { peach: "bg-peach-text", lemon: "bg-lemon-text", lav: "bg-lav-text" };

const nothing = (planFailed) => (planFailed ? "Nothing to log this week. Your plan couldn't be checked." : "Nothing needs you this week.");

/** `[ref, keep]`: a logged count leaves the list and would take the keyboard's place with it, so after `keep()` the place goes to the ref. */
function useKeepsFocus(items) {
  const target = useRef(null);
  const refocus = useRef(false);
  useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    target.current?.focus({ preventScroll: true });
  }, [items]);
  return [target, useCallback(() => { refocus.current = true; }, [])];
}

const PILL = "pointer-events-auto flex h-11 min-w-0 items-center gap-2 rounded-full bg-card px-4 text-[13.5px] shadow-[var(--shadow-card)]";

/** The week in one line: the first thing that needs the person, and how much more there is behind it. The list ends above the logo, which is over the page. */
export function WeekPill({ items, ready, planFailed }) {
  const [open, setOpen] = useState(false);
  const box = useDismiss(open, setOpen);
  const [target, keep] = useKeepsFocus(items);
  if (!ready || items.length === 0) {
    return (
      <p ref={target} tabIndex={-1} data-fade="" className={cn(PILL, "text-muted-fg outline-none")}>
        {ready ? nothing(planFailed) : <Loader label="Checking your week" />}
      </p>
    );
  }
  const [first] = items;
  const more = items.length - 1;
  return (
    <div ref={box} className="relative min-w-0" data-fade="">
      <button ref={target} type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className={cn(PILL, "max-w-[min(100%,460px)] text-left transition-colors hover:bg-card-alt")}>
        <span className="shrink-0 font-extrabold text-fg">This week</span>
        <span aria-hidden="true" className={cn("h-2 w-2 shrink-0 rounded-full", DOT[first.tone])} />
        <span className="min-w-0 truncate text-fg">{first.title}</span>
        {first.short ? <span className={cn("shrink-0 font-bold", first.tone === "peach" || first.short === "due today" ? "text-peach-text" : "text-muted-fg")}>{first.short}</span> : null}
        {more > 0 ? <span className="shrink-0 font-bold tabular-nums text-muted-fg">+{more}<span className="sr-only"> more</span></span> : null}
        <ChevronDown size={14} aria-hidden="true" className={cn("shrink-0 text-muted-fg transition-transform", open && "rotate-180")} />
      </button>
      {open ? (
        <div className="ui-reveal pointer-events-auto absolute left-1/2 top-[calc(100%+8px)] w-[min(460px,calc(100vw-32px))] -translate-x-1/2 rounded-[var(--radius-xl)] bg-card p-2 [animation-duration:240ms]" style={{ boxShadow: "var(--shadow-float)" }}>
          <ul className="grid max-h-[max(180px,calc(50dvh-146px))] gap-1 overflow-y-auto [scrollbar-width:thin]">
            {items.map((x) => (
              <Todo key={x.key} item={x} onLogged={keep} />
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

/** `few`: how many to show before "Show all". */
export function ThisWeekStrip({ items, ready, planFailed, few = 4, className }) {
  const [all, setAll] = useState(false);
  const [heading, keep] = useKeepsFocus(items);

  if (ready && items.length === 0) {
    return (
      <p className={cn("px-1 text-[13px] text-muted-fg", className)} data-fly="">
        {nothing(planFailed)}
      </p>
    );
  }
  const shown = all ? items : items.slice(0, few);
  return (
    <Card data-fly="" padding={12} className={cn("flex flex-col gap-x-4 gap-y-1 sm:flex-row", className)}>
      <div className="flex shrink-0 items-center justify-between gap-2 px-2 pt-1 sm:w-[104px] sm:flex-col sm:items-start sm:justify-start sm:gap-1 sm:pt-2">
        <h2 ref={heading} tabIndex={-1} className="text-[14px] font-extrabold leading-[1.3] text-fg outline-none">This week</h2>
        {ready && items.length > few ? (
          <button type="button" aria-expanded={all} onClick={() => setAll((v) => !v)} className="link-target text-[13px] font-semibold text-muted-fg underline underline-offset-4 hover:text-fg">
            {all ? "Show fewer" : `Show all ${items.length}`}
          </button>
        ) : null}
      </div>
      {ready ? (
        <ul className="grid min-w-0 flex-1 gap-1 [grid-template-columns:repeat(auto-fit,minmax(min(100%,250px),1fr))]">
          {shown.map((x) => (
            <Todo key={x.key} item={x} onLogged={keep} />
          ))}
        </ul>
      ) : (
        <div className="flex min-h-[60px] items-center px-2 text-[13px] text-muted-fg"><Loader label="Checking your week" /></div>
      )}
    </Card>
  );
}

function Todo({ item, onLogged }) {
  const target = useTodoTarget()(item.to);
  const Go = target.href ? Link : "button";
  return (
    <li className="flex min-w-0 items-start gap-1.5">
      <Go
        {...target}
        {...(target.href ? {} : { type: "button" })}
        className="flex min-h-[60px] min-w-0 flex-1 items-start gap-2.5 rounded-[14px] px-2.5 py-2 text-left transition-colors hover:bg-card-alt"
      >
        <span aria-hidden="true" className={cn("mt-[5px] h-2 w-2 shrink-0 rounded-full", DOT[item.tone])} />
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 break-words text-[13.5px] font-bold leading-[1.3] text-fg">{item.title}</span>
          <span className={cn("mt-0.5 block break-words text-[12.5px] leading-[1.4]", item.tone === "peach" ? "text-peach-text" : "text-muted-fg")}>{item.detail}</span>
        </span>
        <ChevronRight size={15} aria-hidden="true" className="mt-0.5 shrink-0 text-muted-fg" />
      </Go>
      {item.log ? <LogOne log={item.log} title={item.title} onLogged={onLogged} /> : null}
    </li>
  );
}

/** One tap logs one. The toast speaks only once the server has it, and can take it back. */
function LogOne({ log, title, onLogged }) {
  const { save } = useSaveEntry(log.goalId);
  const what = log.unit ? `1 (${log.unit})` : "1";
  return (
    <Button
      variant="soft"
      size="sm"
      className="shrink-0 pointer-coarse:h-11"
      aria-label={`Log ${what} for ${title}`}
      onClick={async () => {
        onLogged();
        const res = await save(1);
        if (!res.ok) return;
        toast.success(`Logged ${what} for ${title}`, log.keeps ? undefined : { action: { label: "Undo", onClick: () => removeEntry(log.goalId, res.entry) } });
      }}
    >
      Log 1
    </Button>
  );
}
