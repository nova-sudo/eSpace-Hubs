"use client";

/**
 * An entry the person allowed the agent to save, with a way back. Undo names
 * the entry it deletes and asks once more, as every change the agent makes does.
 */

import { useState } from "react";
import { Undo2 } from "lucide-react";
import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";
import { noteUndone } from "./agent-store";
import { callTool } from "./card-frame";

export function SavedEntry({ part, small }) {
  const { undo } = part;
  const [state, setState] = useState("saved");
  const [problem, setProblem] = useState(null);
  const busy = state === "deleting";

  async function remove() {
    setState("deleting");
    setProblem(null);
    const r = await callTool("delete_entry", { goal_id: undo.goalId, entry_id: undo.entryId });
    if (!r.isError) return noteUndone(part.id, undo);
    setState("asking");
    setProblem(r.content?.[0]?.text ?? "It couldn't be deleted. Try again.");
  }

  const text = small ? "text-[13px]" : "text-[14px]";
  if (undo.done) return <p role="status" className={text}>Deleted: {undo.what}</p>;
  if (state === "saved") {
    return (
      <div className={cn("flex flex-wrap items-center justify-between gap-x-3 gap-y-1", text)}>
        <span className="min-w-0 [overflow-wrap:anywhere]">Saved: {undo.what}</span>
        <Button size="sm" variant="soft" className="max-sm:h-[44px]" aria-label={`Undo: delete ${undo.what}`} onClick={() => setState("asking")}>
          <Undo2 size={14} aria-hidden="true" />
          Undo
        </Button>
      </div>
    );
  }
  return (
    <div role="group" aria-label="Delete this entry?" className={cn("flex flex-col gap-2", text)}>
      <p className="[overflow-wrap:anywhere]">
        <span className="font-bold">Delete this entry?</span> {undo.what}, on {undo.goal}.
      </p>
      {problem ? <p role="alert">{problem}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" className="max-sm:h-[44px]" autoFocus disabled={busy} onClick={remove}>{busy ? "Deleting…" : "Delete entry"}</Button>
        <Button size="sm" variant="soft" className="max-sm:h-[44px]" disabled={busy} onClick={() => setState("saved")}>Keep it</Button>
      </div>
    </div>
  );
}
