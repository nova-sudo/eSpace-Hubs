"use client";

/** The agent kept something about how the person likes things, or let it go. Either can be taken back. */

import { useState } from "react";
import { Undo2 } from "lucide-react";
import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";
import { useAgentProfile } from "./use-agent-profile";

export function Remembered({ content, small }) {
  const { profile, remember, forget } = useAgentProfile();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const { text, forgotten } = content;
  // It may also have been taken back in Settings, or on another visit.
  const kept = profile ? profile.memory.find((m) => m.text === text) : undefined;
  const undone = profile ? Boolean(kept) === Boolean(forgotten) : false;

  async function undo() {
    setBusy(true);
    setProblem(await (forgotten ? remember(text) : forget(kept?.id ?? content.id)));
    setBusy(false);
  }
  return (
    <div className={cn("flex flex-wrap items-center justify-between gap-x-3 gap-y-1", small ? "text-[13px]" : "text-[14px]")}>
      <span className="min-w-0 [overflow-wrap:anywhere]" role="status">
        <span className="font-bold">{kept || (!profile && !forgotten) ? "Remembered:" : "Forgotten:"}</span> {text}
      </span>
      {undone ? null : (
        <Button size="sm" variant="ghost" className="max-sm:h-[44px]" disabled={busy} onClick={() => void undo()}>
          <Undo2 size={14} aria-hidden="true" />
          Undo
        </Button>
      )}
      {problem ? <p role="alert" className="w-full">{problem}</p> : null}
    </div>
  );
}
