"use client";

import { useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { Badge, Button, Card, Label } from "@/components/ui";
import { weekName } from "./compare-weeks";
import { dropNoteDraft, getNoteDrafts, setNoteDraft, subscribeNoteDrafts } from "./note-drafts";
import { updateSnapshotNote } from "./snapshots-store";

/**
 * The week's note — read view plus an inline editor wired to
 * `updateSnapshotNote`. The text being written lives in note-drafts.js,
 * by week: choosing another week keeps it, and Cancel drops it.
 */
export function WeekNote({ snapshot, withYear = false }) {
  const draft = useSyncExternalStore(subscribeNoteDrafts, getNoteDrafts, getNoteDrafts)[snapshot.week];
  const editing = draft !== undefined;
  const changed = editing && draft.trim() !== (snapshot.note || "").trim();
  // Focus follows a press on Add or Edit, not a draft that was already open.
  const [opened, setOpened] = useState(false);
  const [saving, setSaving] = useState(false);
  const name = weekName(snapshot.week, withYear);

  async function save() {
    if (saving) return;
    setSaving(true);
    const r = await updateSnapshotNote(snapshot.week, draft.trim());
    setSaving(false);
    if (!r?.ok) {
      toast.error(
        `Couldn't save note: ${r?.error?.message || "the server didn't respond"}`,
        { action: { label: "Retry", onClick: () => void save() } },
      );
      return;
    }
    dropNoteDraft(snapshot.week);
    toast.success("Note saved.");
  }

  return (
    <Card data-fly className="flex shrink-0 grow flex-col">
      <div className="flex min-h-11 items-center justify-between gap-3">
        <Label as="h3">{name} note</Label>
        {!editing ? (
          <Button
            size="lg"
            variant="soft"
            className="px-4"
            aria-label={`${snapshot.note ? "Edit" : "Add"} note for ${name.toLowerCase()}`}
            onClick={() => {
              setOpened(true);
              setNoteDraft(snapshot.week, snapshot.note || "");
            }}
          >
            {snapshot.note ? "Edit note" : "Add note"}
          </Button>
        ) : changed ? (
          <Badge tone="lemon">Not saved yet</Badge>
        ) : null}
      </div>
      {editing ? (
        <div className="mt-2 flex flex-col gap-2">
          <textarea
            value={draft}
            onChange={(e) => setNoteDraft(snapshot.week, e.target.value)}
            rows={3}
            maxLength={8000}
            autoFocus={opened}
            aria-label={`Note for ${name.toLowerCase()}`}
            placeholder="What made this week what it was: a shipped feature, an incident, a week off…"
            className="w-full resize-y rounded-[var(--radius-lg)] border border-field-line bg-card p-3 text-[14px] leading-[1.5] text-fg outline-none placeholder:text-dim-fg focus:ring-2 focus:ring-ink"
          />
          <div className="flex gap-2">
            <Button size="lg" onClick={() => void save()} disabled={saving}>
              {saving ? "Saving…" : "Save note"}
            </Button>
            <Button size="lg" variant="soft" onClick={() => dropNoteDraft(snapshot.week)} disabled={saving}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <p className="mt-1 whitespace-pre-wrap break-words text-[14px] leading-[1.5] text-fg">
          {snapshot.note || <span className="text-muted-fg">No note for this week.</span>}
        </p>
      )}
    </Card>
  );
}
