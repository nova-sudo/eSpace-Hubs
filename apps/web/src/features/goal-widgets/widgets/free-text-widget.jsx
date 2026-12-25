"use client";

import { Button, Label } from "@/components/ui";
import { cn } from "@/lib/cn";
import { WidgetShell } from "../widget-shell";
import { useGoalInputs } from "@/features/goal-inputs";
import {
  RemoveButton,
  SavedNote,
  canRemoveEntries,
  useDraftFlush,
  useRemoval,
  useSaveEntry,
  useStoredDraft,
} from "@/features/goal-editors";
import { fullDate } from "@/lib/date";
import { plural } from "@/lib/fmt";

/** The longest text one entry holds (goal-inputs `validateInput`). */
const MAX_LENGTH = 2000;

/**
 * Free-text journal. Each entry is a dated note the user writes. Useful
 * for goals that are narrative in nature (e.g. "write 1 insight per week").
 * The box comes before the entries: under a long history it was off screen.
 */
export function FreeTextWidget({ spec, goal, variant = "light", className, onRetry }) {
  const { entries } = useGoalInputs(goal?.id);
  const { save, note, saving } = useSaveEntry(goal?.id);
  const { draft, setDraft, discard, settle } = useStoredDraft({ goalId: goal?.id, initial: "" });
  const { listRef, fallbackRef, removeEntry } = useRemoval(goal?.id);
  const dirty = Boolean(draft.trim());
  const prompt = spec.manual?.prompt || "Capture a short note";

  function submit() {
    const body = draft.trim();
    if (!body) return { ok: false };
    if (saving) return { ok: false };
    const saved = save(body, {
      saved: "Saved to your journal",
      failed: "Not saved. Your note is still here.",
      onSaved: () => settle(draft, ""),
    });
    return { ok: true, saved };
  }

  useDraftFlush({ dirty, flush: submit, focus: () => fallbackRef.current?.focus(), discard });

  return (
    <WidgetShell
      spec={spec}
      variant={variant}
      label={`Journal · ${plural(entries.length, "entry", "entries")}`}
      title={goal?.title || spec.title}
      onRetry={onRetry}
      className={className}
    >
      <div className="flex h-full flex-col gap-2">
        <Label>{prompt}</Label>
        <div className="flex items-end gap-1.5">
          <textarea
            ref={fallbackRef}
            data-draft-registered=""
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Write a short note…"
            rows={2}
            maxLength={MAX_LENGTH}
            aria-label={prompt}
            className={cn(
              "max-h-[160px] min-h-[64px] min-w-0 flex-1 resize-none rounded-[var(--radius-lg)] bg-card-alt px-3.5 py-2.5 text-[14px] text-fg border border-field-line outline-none placeholder:text-dim-fg focus:ring-2 focus:ring-ink",
            )}
          />
          <Button size="sm" disabled={!dirty || saving} onClick={submit}>
            Log
          </Button>
        </div>
        <SavedNote note={note} />
        <ul ref={listRef} className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto pr-1 text-[13px]">
          {entries.length === 0 ? <li className="text-muted-fg">No entries yet.</li> : null}
          {entries.slice().reverse().map((e, i) => {
            const day = fullDate(new Date(e.ts).toISOString());
            return (
              <li
                key={e.id || `${e.ts}-${i}`}
                className="flex flex-col gap-0.5 rounded-[var(--radius-md)] bg-card-alt px-2.5 py-1.5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11.5px] text-muted-fg">{day}</span>
                  {canRemoveEntries(goal?.id) ? (
                    <RemoveButton what={`the entry of ${day}`} onClick={() => removeEntry(e, "Entry", i)} />
                  ) : null}
                </div>
                <div className="whitespace-pre-wrap break-words text-fg">{String(e.value)}</div>
              </li>
            );
          })}
        </ul>
      </div>
    </WidgetShell>
  );
}
