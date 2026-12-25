"use client";

import { useEffect, useRef, useState } from "react";
import { CalendarDays } from "lucide-react";
import { Button, Input } from "@/components/ui";
import { cn } from "@/lib/cn";
import { dayLabel } from "./plan-timeline";

export const dateButtonId = (id) => `plan-date-${id}`;

/** The day an action is due, and changing it in place. An empty date means no date. */
export function ActionDate({ action: a, today, late, saving, onSave }) {
  const [value, setValue] = useState(null);
  const open = value !== null;
  const buttonRef = useRef(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !open) buttonRef.current?.focus();
    wasOpen.current = open;
  }, [open]);

  if (!open) {
    return (
      <button
        ref={buttonRef}
        id={dateButtonId(a.id)}
        type="button"
        // Not `disabled`: the keyboard's place is here while the date is saved.
        aria-disabled={saving || undefined}
        onClick={() => {
          if (!saving) setValue(a.due ?? "");
        }}
        aria-label={a.due ? `Due by ${dayLabel(a.due, today)}. Change the date of ${a.title}` : `Add a date to ${a.title}`}
        className={cn(
          "inline-flex min-h-8 items-center gap-1.5 rounded-full bg-card-alt px-2.5 text-[13px] font-semibold tabular-nums transition-opacity hover:opacity-80 aria-disabled:opacity-60 pointer-coarse:min-h-11",
          late ? "text-peach-text" : "text-fg",
        )}
      >
        <CalendarDays size={14} aria-hidden="true" />
        {a.due ? `By ${dayLabel(a.due, today)}` : "Add a date"}
      </button>
    );
  }
  const close = () => setValue(null);
  return (
    <form
      className="flex flex-wrap items-center gap-1.5"
      onKeyDown={(e) => {
        if (e.key === "Escape") close();
      }}
      onSubmit={(e) => {
        e.preventDefault();
        const to = value || null;
        close();
        if (to !== (a.due ?? null)) onSave(to);
      }}
    >
      <Input
        autoFocus
        type="date"
        max="9999-12-31"
        className="w-[160px]"
        aria-label={`Do it by, ${a.title}`}
        value={value}
        onChange={(e) => setValue(e.target.value)}
      />
      <Button type="submit" size="sm">{value || !a.due ? "Save date" : "Remove date"}</Button>
      <Button type="button" variant="soft" size="sm" onClick={close}>Cancel</Button>
    </form>
  );
}
