"use client";

import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { Badge, Button, Card, IconButton, Input } from "@/components/ui";
import { TIER_LABELS, tierTone } from "@/features/goal-tiers";
import { addAction, isLate, LIMITS, removeAction, titleError, updateAction } from "./plan-editor";

let added = 0;
export const titleFieldId = (key) => `plan-action-${key}`;
const addButtonId = (goalId) => `plan-add-${goalId}`;

/** The plan's actions under their goals, to rename, re-date, add and remove. */
export function EditActions({ goals, onChange, showErrors, today }) {
  // Adding or removing a row would otherwise drop keyboard focus.
  const focusNext = useRef(null);
  useEffect(() => {
    if (!focusNext.current) return;
    document.getElementById(focusNext.current)?.focus();
    focusNext.current = null;
  }, [goals]);

  return goals.map((g) => {
    const full = g.actions.length >= LIMITS.actions;
    return (
      <Card key={g.goalId} data-fly="">
        <div className="flex items-start justify-between gap-4">
          <h3 className="min-w-0 break-words text-[15px] font-bold leading-[1.3]">{g.title}</h3>
          <Badge tone={tierTone(g.tier)} className="shrink-0">{TIER_LABELS[g.tier]}</Badge>
        </div>
        <ul className="mt-3">
          {g.actions.map((a, i) => (
            <ActionRow
              key={a.key}
              action={a}
              name={`action ${i + 1} for ${g.title}`}
              error={showErrors ? titleError(a.title) : null}
              late={isLate(a, today)}
              onChange={(patch) => onChange(updateAction(goals, g.goalId, a.key, patch))}
              onRemove={() => {
                const near = g.actions[i + 1] ?? g.actions[i - 1];
                focusNext.current = near ? titleFieldId(near.key) : addButtonId(g.goalId);
                onChange(removeAction(goals, g.goalId, a.key));
              }}
            />
          ))}
        </ul>
        {g.actions.length === 0 ? (
          <p className="text-[13px] text-muted-fg">No actions, so this goal won&apos;t be in the plan.</p>
        ) : null}
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Button
            id={addButtonId(g.goalId)}
            type="button"
            variant="soft"
            size="sm"
            disabled={full}
            aria-label={`Add an action for ${g.title}`}
            onClick={() => {
              added += 1;
              const key = `new-${added}`;
              focusNext.current = titleFieldId(key);
              onChange(addAction(goals, g.goalId, key));
            }}
          >
            Add an action
          </Button>
          {full ? <span className="text-[12.5px] text-muted-fg">A goal can have {LIMITS.actions} actions at most.</span> : null}
        </div>
      </Card>
    );
  });
}

function ActionRow({ action, name, error, late, onChange, onRemove }) {
  const id = titleFieldId(action.key);
  const notes = [error && `${id}-error`, late && `${id}-late`].filter(Boolean).join(" ") || undefined;
  return (
    <li className="border-t border-line py-3">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 sm:grid-cols-[minmax(0,1fr)_170px_auto]">
        <Input
          id={id}
          className="col-span-2 sm:col-span-1"
          aria-label={`What to do, ${name}`}
          aria-invalid={error ? true : undefined}
          aria-describedby={notes}
          placeholder="What needs doing?"
          value={action.title}
          onChange={(e) => onChange({ title: e.target.value })}
        />
        <Input
          type="date"
          max="9999-12-31"
          aria-label={`Do it by, ${name}`}
          aria-describedby={notes}
          value={action.due}
          onChange={(e) => onChange({ due: e.target.value })}
        />
        <IconButton label={`Remove ${name}`} onCard onClick={onRemove}>
          <X size={16} aria-hidden="true" />
        </IconButton>
      </div>
      {error ? <p id={`${id}-error`} className="mt-1.5 text-[12.5px] font-semibold text-peach-text">{error}</p> : null}
      {late ? <p id={`${id}-late`} className="mt-1.5 text-[12.5px] text-lemon-text">This date has passed, so it will show as late.</p> : null}
      {action.done ? <p className="mt-1.5 text-[12.5px] text-muted-fg">Done</p> : null}
    </li>
  );
}
