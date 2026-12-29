"use client";

/** Settings → AI assistants: what the app's own agent remembers, and whether Home opens with news. */

import { useState } from "react";
import { X } from "lucide-react";
import { toast } from "sonner";
import { Button, Card, Checkbox, ConfirmDialog, IconButton, Loader, Section } from "@/components/ui";
import { useAgentProfile } from "./use-agent-profile";

export function AgentMemoryPanel() {
  const { profile, error, retry, forget, forgetAll, setOpening } = useAgentProfile();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);

  async function run(work) {
    setBusy(true);
    const failed = await work();
    setBusy(false);
    if (failed) toast.error(failed);
  }
  const memory = profile?.memory ?? [];
  return (
    <Section title="Your agent in eSpace Hubs">
      <Card padding={24}>
        {profile ? (
          <>
            <h3 className="text-[15px] font-bold">What it remembers</h3>
            <p className="mt-1 max-w-[68ch] text-[13.5px] leading-[1.5] text-muted-fg">
              {memory.length ? "How you like things shown. It uses these in every new conversation." : "Nothing yet. Tell it how you like things, for example “show me lines, not bars”, and it keeps that here."}
            </p>
            {memory.length ? (
              <ul className="mt-3">
                {memory.map((m) => (
                  <li key={m.id} className="flex min-h-[44px] items-center justify-between gap-3 border-t border-line text-[14px] first:border-0">
                    <span className="min-w-0 [overflow-wrap:anywhere]">{m.text}</span>
                    <IconButton label={`Forget: ${m.text}`} size="sm" disabled={busy} className="max-sm:h-[44px] max-sm:w-[44px]" onClick={() => void run(() => forget(m.id))}>
                      <X size={14} />
                    </IconButton>
                  </li>
                ))}
              </ul>
            ) : null}
            {memory.length > 1 ? (
              <Button variant="soft" size="sm" className="mt-3" disabled={busy} onClick={() => setAsking(true)}>
                Forget everything
              </Button>
            ) : null}
            <div className="mt-6 flex items-start gap-3">
              <Checkbox checked={profile.opening} disabled={busy} label="Open Home with what changed" onChange={() => void run(() => setOpening(!profile.opening))} />
              <div className="-mt-0.5">
                <p className="text-[14px] font-bold">Open Home with what changed</p>
                <p className="text-[13px] leading-[1.5] text-muted-fg">When a goal slipped, a check-in was missed or a plan action ran late in the last week, Home shows it first, once a day.</p>
              </div>
            </div>
          </>
        ) : error ? (
          <div role="alert" className="flex flex-wrap items-center gap-3 text-[13.5px]">
            This couldn&apos;t be loaded.
            <Button size="sm" variant="soft" onClick={retry}>Try again</Button>
          </div>
        ) : (
          <Loader label="Loading what it remembers" />
        )}
      </Card>
      <ConfirmDialog
        open={asking}
        title="Forget everything?"
        body="The agent starts again without your preferences. Pinned views stay."
        confirmLabel="Forget everything"
        busy={busy}
        onClose={() => setAsking(false)}
        onConfirm={() => void run(forgetAll).then(() => setAsking(false))}
      />
    </Section>
  );
}
