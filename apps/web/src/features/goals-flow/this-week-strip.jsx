"use client";

/**
 * "This week" at the top of Home: the few things that need the person, worst
 * first (this-week.js). A plain count is logged from here with one tap; the
 * rest opens where it is done.
 */

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { toast } from "sonner";
import { Button, Card, Loader } from "@/components/ui";
import { useSaveEntry } from "@/features/goal-editors";
import { removeEntry } from "@/features/goal-inputs";
import { cn } from "@/lib/cn";
import { useTodoTarget } from "./use-home-todo";

const DOT = { peach: "bg-peach-text", lemon: "bg-lemon-text", lav: "bg-lav-text" };

/** `few`: how many to show before "Show all". `maxHeight`: scrolls inside past it, where the page can't grow. */
export function ThisWeekStrip({ items, ready, planFailed, few = 4, maxHeight, className }) {
  const [all, setAll] = useState(false);
  const heading = useRef(null);
  // A logged count leaves the strip and would take the keyboard's place with it.
  const refocus = useRef(false);
  useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    heading.current?.focus({ preventScroll: true });
  }, [items]);

  if (ready && items.length === 0) {
    return (
      <p className={cn("px-1 text-[13px] text-muted-fg", className)} data-fly="">
        {planFailed ? "Nothing to log this week. Your plan couldn't be checked." : "Nothing needs you this week."}
      </p>
    );
  }
  const shown = all ? items : items.slice(0, few);
  return (
    <Card data-fly="" padding={12} className={cn("flex flex-col gap-x-4 gap-y-1 overflow-y-auto [scrollbar-width:thin] sm:flex-row", className)} style={maxHeight ? { maxHeight } : undefined}>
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
            <Todo key={x.key} item={x} onLogged={() => { refocus.current = true; }} />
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
