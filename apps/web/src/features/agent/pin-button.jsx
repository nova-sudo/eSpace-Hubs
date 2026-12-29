"use client";

/** Keeps a view on Home or Overview, where it opens with the numbers of that day. */

import { useState } from "react";
import { Pin } from "lucide-react";
import { toast } from "sonner";
import { IconButton, useDismiss } from "@/components/ui";
import { hasGoalsMap, useActiveHubStrict } from "@/features/hubs";
import { cn } from "@/lib/cn";
import { FOCUS } from "./blocks/tones";
import { useAgentProfile } from "./use-agent-profile";

const PLACES = { home: "Home", overview: "Overview" };

export function PinButton({ content }) {
  const hub = useActiveHubStrict().id;
  const { pin } = useAgentProfile();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const box = useDismiss(open, setOpen);
  if (!content.request) return null;
  // Only the map has a place for them on Home.
  const places = hasGoalsMap(hub) ? ["home", "overview"] : ["overview"];

  async function pinTo(place) {
    setOpen(false);
    setBusy(true);
    const failed = await pin(hub, place, content.request);
    setBusy(false);
    if (failed) toast.error(failed);
    else toast.success(`Pinned to ${PLACES[place]}. It opens with new numbers each time.`);
  }
  const several = places.length > 1;
  return (
    <div ref={box} className="relative shrink-0">
      <IconButton
        label={several ? "Pin this view" : `Pin to ${PLACES[places[0]]}`}
        size="sm"
        onCard
        disabled={busy}
        aria-expanded={several ? open : undefined}
        className="max-sm:h-[44px] max-sm:w-[44px]"
        onClick={() => (several ? setOpen((v) => !v) : void pinTo(places[0]))}
      >
        <Pin size={15} />
      </IconButton>
      {open ? (
        <div className="absolute right-0 top-[calc(100%+6px)] z-10 flex w-max flex-col rounded-[var(--radius-lg)] bg-card p-1.5 shadow-[var(--shadow-float),0_0_0_1px_var(--line)]">
          {places.map((p) => (
            <button key={p} type="button" onClick={() => void pinTo(p)} className={cn("min-h-9 rounded-[var(--radius-md)] px-3 text-left text-[13.5px] font-semibold hover:bg-card-alt max-sm:min-h-[44px]", FOCUS)}>
              Pin to {PLACES[p]}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
