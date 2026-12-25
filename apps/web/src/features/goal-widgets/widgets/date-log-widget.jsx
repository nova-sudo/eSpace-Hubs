"use client";

import { fmtTarget, plural } from "@/lib/fmt";
import { useMemo, useState } from "react";
import { Button, Input, Label } from "@/components/ui";
import { WidgetShell } from "../widget-shell";
import { useGoalInputs } from "@/features/goal-inputs";
import {
  RemoveButton,
  SavedNote,
  canRemoveEntries,
  dayEntry,
  dayLabel,
  dayOfEntry,
  todayDay,
  useRemoval,
  useSaveEntry,
} from "@/features/goal-editors";

/**
 * "Date log" — a day something happened, with an optional note.
 * Example goals: "Publish 2 tech-talks this year". Each talk is a date-entry.
 *
 * An entry is filed under its own day, so it fills the period it happened in
 * (see goal-editors/entry-day.js). Entries logged before that rule still
 * count for the day they were typed on, here and everywhere else; the list
 * shows and sorts them by the day they are about.
 */
export function DateLogWidget({ spec, goal, variant = "light", className, onRetry }) {
  const { entries } = useGoalInputs(goal?.id);
  const { save, note: status, say, saving } = useSaveEntry(goal?.id);
  const { listRef, fallbackRef, removeEntry } = useRemoval(goal?.id);
  const [date, setDate] = useState(() => todayDay());
  const [note, setNote] = useState("");

  function logEntry() {
    const entry = dayEntry(date, { taken: entries.map((e) => e.ts) });
    if (entry.error) {
      say({ kind: "failed", text: entry.error });
      fallbackRef.current?.focus();
      return;
    }
    void save(entry.value, {
      ts: entry.ts,
      note: note.trim() || undefined,
      saved: `Saved · ${dayLabel(date)}`,
      failed: "Not saved. What you typed is still here.",
      onSaved: () => setNote((now) => (now === note ? "" : now)),
    });
  }

  const rows = useMemo(
    () =>
      entries
        .map((entry) => ({ entry, day: dayOfEntry(entry) }))
        .sort((a, b) => b.day.localeCompare(a.day) || b.entry.ts - a.entry.ts),
    [entries],
  );

  const target = spec.manual?.target;
  const reachedTarget =
    target && target.op === ">=" ? entries.length >= target.value : null;

  return (
    <WidgetShell
      spec={spec}
      variant={variant}
      label={`Date log · ${plural(entries.length, "entry", "entries")}`}
      title={goal?.title || spec.title}
      onRetry={onRetry}
      className={className}
    >
      <div className="flex h-full flex-col gap-2">
        <div className="flex items-baseline gap-2">
          <div className="text-[30px] font-extrabold leading-none tracking-[-0.04em] tabular-nums text-fg sm:text-[36px]">
            {entries.length}
          </div>
          <span className="text-[13px] text-muted-fg">
            {spec.manual?.unit || "events"}
            {target ? ` · target ${fmtTarget({ op: target.op, value: target.value })}` : ""}
            {reachedTarget ? " · reached" : ""}
          </span>
        </div>
        <Label>{spec.manual?.prompt || "Log dated events"}</Label>
        {/* Wraps rather than squeezes: a date field has a wide minimum, and
            on a phone the note got what was left. */}
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <Input
            ref={fallbackRef}
            type="date"
            value={date}
            max={todayDay()}
            onChange={(e) => setDate(e.target.value)}
            aria-label="Date it happened"
            className="min-w-[150px] flex-1 basis-[150px]"
          />
          <Input
            placeholder="Note (optional)"
            value={note}
            maxLength={500}
            onChange={(e) => setNote(e.target.value)}
            aria-label="Note (optional)"
            className="min-w-[150px] flex-[2] basis-[150px]"
          />
          <Button size="sm" className="shrink-0" onClick={logEntry} disabled={saving}>
            Log
          </Button>
        </div>
        <SavedNote note={status} />
        <ul ref={listRef} className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto pr-1 text-[13px]">
          {rows.map(({ entry: e, day }, i) => (
            <li
              key={e.id || `${e.ts}-${i}`}
              className="flex items-center gap-2 rounded-[var(--radius-md)] bg-card-alt px-2 py-1.5"
            >
              <span className="shrink-0 font-bold text-fg">{dayLabel(day)}</span>
              <span className="min-w-0 flex-1 truncate text-muted-fg" title={e.note || undefined}>
                {e.note || "No note"}
              </span>
              {canRemoveEntries(goal?.id) ? (
                <RemoveButton
                  what={`the entry of ${dayLabel(day)}${e.note ? `, ${e.note}` : ""}`}
                  onClick={() => removeEntry(e, "Entry", i)}
                />
              ) : null}
            </li>
          ))}
        </ul>
      </div>
    </WidgetShell>
  );
}
