"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button, Checkbox, Input, ItemEvidence, Label } from "@/components/ui";
import { WidgetShell } from "../widget-shell";
import { useGoalInputs } from "@/features/goal-inputs";
import { RemoveButton, SavedNote, restoreItem, useRemoval, useSaveEntry } from "@/features/goal-editors";
import { useGoalContext, resolveMilestoneItems } from "@/features/goal-context";

/**
 * Milestone checklist.
 *
 * Three sources, in priority:
 *   1. The user's edits — `goal-inputs` latest entry's `items` array.
 *   2. The user's context answers — every `kind: "list"` answer the user
 *      gave to the AI's `context.questions` block flows in as milestones,
 *      flattened in question order. This is the "I just defined what done
 *      looks like, those should be my milestones" path.
 *   3. The AI-pre-seeded items in `spec.manual.items` — older specs that
 *      didn't go through context collection.
 *
 * Once the user toggles or adds, an entry is written; from then on, the
 * entries list owns the source of truth. If the user later wipes every
 * milestone (entries.items.length === 0), we fall back to the context
 * seed again — that way "edit truths" → "wipe list" → "save" is a clean
 * way to re-seed from the latest truths.
 */
export function MilestoneWidget({ spec, goal, variant = "light", className, onRetry }) {
  const { entries, latest } = useGoalInputs(goal?.id);
  const { save, note, saving } = useSaveEntry(goal?.id);
  const { listRef, fallbackRef, removed } = useRemoval(goal?.id);
  const { answers: contextAnswers } = useGoalContext(goal?.id);
  // One-time milestone: an emptied list re-seeds from the latest truths.
  const items = useMemo(
    () =>
      resolveMilestoneItems(latest?.value?.items, spec, contextAnswers, {
        reseedOnEmpty: true,
      }),
    [latest, spec, contextAnswers],
  );
  const done = items.filter((i) => i.done).length;
  const total = items.length;
  const pct = total === 0 ? 0 : Math.round((done / total) * 100);

  const [draft, setDraft] = useState("");
  const promptCopy = spec.manual?.prompt || "Check off milestones";

  // Undo comes later, from a toast: it works on the list as it is then.
  const latestItems = useRef(items);
  useLayoutEffect(() => {
    latestItems.current = items;
  });

  function write(next, opts) {
    return save({ items: next }, opts);
  }

  function toggle(id) {
    const next = items.map((it) =>
      it.id === id ? { ...it, done: !it.done } : it,
    );
    write(next);
  }

  function add() {
    const label = draft.trim();
    if (!label || saving) return;
    const next = [
      ...items,
      { id: `m-${Date.now()}`, label, done: false },
    ];
    write(next, {
      failed: "Not added. What you typed is still here.",
      onSaved: () => setDraft((now) => (now === draft ? "" : now)),
    });
  }

  function remove(item, index) {
    const saving = write(items.filter((it) => it.id !== item.id));
    const undo = () => void write(restoreItem(latestItems.current, item, index));
    removed(`“${item.label}”`, index, undo, saving);
  }

  function setEvidence(id, text) {
    const next = items.map((it) =>
      it.id === id ? { ...it, evidence: text || undefined } : it,
    );
    write(next);
  }

  return (
    <WidgetShell
      spec={spec}
      variant={variant}
      label={`Milestones · ${done}/${total}`}
      title={goal?.title || spec.title}
      onRetry={onRetry}
      className={className}
    >
      <div className="flex h-full flex-col gap-2">
        <div className="flex items-baseline gap-2">
          <div className="text-[30px] font-extrabold leading-none tracking-[-0.04em] tabular-nums text-fg sm:text-[36px]">
            {pct}%
          </div>
          <span className="text-[13px] text-muted-fg">complete</span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-track">
          <div className="h-full bg-ink" style={{ width: `${pct}%` }} />
        </div>
        <Label>{promptCopy}</Label>
        <ul ref={listRef} className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto text-[13px]">
          {items.length === 0 ? <li className="text-muted-fg">No milestones yet.</li> : null}
          {items.map((it, i) => (
            <li key={it.id} className="flex flex-col gap-0.5">
              <div className="flex items-center gap-2">
                <Checkbox checked={!!it.done} onChange={() => toggle(it.id)} label={it.label || it.title || "milestone item"} />
                <span
                  className={it.done ? "flex-1 truncate text-muted-fg line-through" : "flex-1 truncate text-fg"}
                  title={it.label}
                >
                  {it.label}
                </span>
                <RemoveButton what={it.label} onClick={() => remove(it, i)} />
              </div>
              <div className="min-w-0 pl-[26px]">
                <ItemEvidence value={it.evidence} variant="dark" onSave={(t) => setEvidence(it.id, t)} />
              </div>
            </li>
          ))}
        </ul>
        {/* Input row — `min-w-0` on parent + child so the text input shrinks
            below its intrinsic width on narrow tiles. Button stays `shrink-0`. */}
        <div className="flex min-w-0 items-center gap-1.5">
          <Input
            ref={fallbackRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                add();
              }
            }}
            placeholder="+ Add milestone"
            aria-label="New milestone"
            className="min-w-0 flex-1"
          />
          <Button size="sm" disabled={!draft.trim() || saving} className="shrink-0" onClick={add}>
            Add
          </Button>
        </div>
        <SavedNote note={note} />
        {/* Footnote count */}
        <Label>
          {entries.length} revision{entries.length === 1 ? "" : "s"}
        </Label>
      </div>
    </WidgetShell>
  );
}
