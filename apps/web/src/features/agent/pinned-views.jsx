"use client";

/**
 * Views the person pinned. Only what a view asks for is kept, so its numbers
 * are read again every time it opens; what the agent wrote itself stays as it
 * was, and the view says from when. Overview draws them; Home keeps them
 * behind one button beside This week, and opens one like an answer.
 */

import { useState } from "react";
import { Pin, PinOff, X } from "lucide-react";
import { toast } from "sonner";
import useSWR from "swr";
import { Button, Card, IconButton, Loader, useDismiss } from "@/components/ui";
import { useActiveHubStrict } from "@/features/hubs";
import { addCard, applyArrangement } from "@/lib/arrangement";
import { cn } from "@/lib/cn";
import { AgentView } from "./agent-view";
import { FOCUS } from "./blocks/tones";
import { showExchange } from "./presence-flags";
import { useAgent } from "./use-agent";
import { useAgentProfile } from "./use-agent-profile";
import { fillParts } from "./use-view-edits";
import { hasWritten, viewFrom } from "./view-edits";

function usePins(place) {
  const hub = useActiveHubStrict().id;
  const { profile, pin, unpin } = useAgentProfile();
  const views = (profile?.views ?? []).filter((v) => v.hub === hub && v.place === place);
  const remove = async ({ id, title, lead, blocks }) => {
    const failed = await unpin(id);
    if (failed) return void toast.error(failed);
    toast(`${title} is unpinned.`, {
      action: { label: "Undo", onClick: () => void pin(hub, place, { title, ...(lead ? { lead } : {}), blocks }).then((why) => why && toast.error(why)) },
    });
  };
  return { hub, views, remove };
}

async function open([, hub, view]) {
  const r = await fillParts(hub, view.blocks);
  if (!r.ok) throw new Error(r.error?.message || "The server didn't respond.");
  const [content, missing] = viewFrom(view, r.data.parts);
  return { content, missing };
}

const pinnedOn = (view) => new Date(view.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const writtenLine = (view) => (hasWritten(view.blocks) ? `What the agent wrote itself is from ${pinnedOn(view)}.` : null);

function PinnedView({ hub, view, onRemove }) {
  const { say, busy } = useAgent();
  // A filter set here would be lost to a reload nobody asked for.
  const { data, error, mutate } = useSWR(["/agent/fill", hub, view], open, { revalidateOnFocus: false, revalidateOnReconnect: false });
  const unpin = (
    <IconButton label={`Unpin ${view.title}`} size="sm" onCard className="max-sm:h-[44px] max-sm:w-[44px]" onClick={() => onRemove(view)}>
      <PinOff size={15} />
    </IconButton>
  );
  if (!data || data.content.blocks.length === 0) {
    return (
      <Card padding={24}>
        <div className="flex items-start justify-between gap-3">
          <h2 className="min-w-0 text-[18px] font-bold tracking-[-0.01em]">{view.title}</h2>
          {unpin}
        </div>
        <div className="mt-2 text-[13.5px] text-muted-fg">
          {error ? (
            <div role="alert" className="flex flex-wrap items-center gap-3">
              This view couldn&apos;t be loaded.
              <Button size="sm" variant="soft" onClick={() => void mutate()}>Try again</Button>
            </div>
          ) : data ? (
            <p>There is nothing to show in it now. {data.missing.join(" ")}</p>
          ) : (
            <Loader label="Reading the newest numbers" />
          )}
        </div>
      </Card>
    );
  }
  const lines = [writtenLine(view), data.missing.length ? `Left out: ${data.missing.join(" ")}` : null].filter(Boolean);
  return (
    <div>
      <AgentView
        id={`pin:${view.id}`}
        content={data.content}
        onSay={say}
        disabled={busy}
        onEdit={(_old, content) => void mutate({ ...data, content }, { revalidate: false })}
        actions={unpin}
      />
      {lines.length ? <p className="mt-2 w-fit rounded-[8px] bg-bg px-1 text-[12.5px] text-muted-fg">{lines.join(" ")}</p> : null}
    </div>
  );
}

/** The views pinned to Overview, above the page's own content. Nothing while there are none. */
export function PinnedViews() {
  const { hub, views, remove } = usePins("overview");
  if (views.length === 0) return null;
  return (
    <section aria-label="Pinned views" className="mb-9 flex flex-col gap-6">
      {views.map((v) => (
        <PinnedView key={v.id} hub={hub} view={v} onRemove={remove} />
      ))}
    </section>
  );
}

/** One button on Home for the views pinned there. */
export function HomePins() {
  const { hub, views, remove } = usePins("home");
  const [listing, setListing] = useState(false);
  const [loading, setLoading] = useState(null);
  const box = useDismiss(listing, setListing);
  if (views.length === 0) return null;

  async function show(view) {
    setLoading(view.id);
    try {
      const { content, missing } = await open([null, hub, view]);
      if (content.blocks.length === 0) return void toast(`There is nothing to show in ${view.title} now. ${missing.join(" ")}`);
      const id = `pin:${view.id}`;
      const lead = [content.lead, writtenLine(view), missing.length ? `Left out: ${missing.join(" ")}` : null].filter(Boolean).join(" ");
      setListing(false);
      showExchange(null);
      applyArrangement((s) => addCard(s, { turnId: id, part: { id, kind: "view", content: lead ? { ...content, lead } : content } }));
    } catch {
      toast.error(`${view.title} couldn't be loaded. Try again.`);
    } finally {
      setLoading(null);
    }
  }
  return (
    <div ref={box} className="relative shrink-0" data-fade="">
      <button
        type="button"
        aria-expanded={listing}
        onClick={() => setListing((v) => !v)}
        className={cn("flex h-11 items-center gap-2 rounded-full bg-card px-4 text-[13.5px] font-extrabold text-fg shadow-[var(--shadow-card)] transition-colors hover:bg-card-alt", FOCUS)}
      >
        <Pin size={14} aria-hidden="true" />
        Pinned <span className="tabular-nums text-muted-fg">{views.length}</span>
      </button>
      {listing ? (
        <ul className="ui-reveal absolute right-0 top-[calc(100%+8px)] z-10 grid w-[min(340px,calc(100vw-32px))] gap-0.5 rounded-[var(--radius-xl)] bg-card p-2 [animation-duration:240ms] max-lg:left-0 max-lg:right-auto" style={{ boxShadow: "var(--shadow-float)" }}>
          {views.map((v) => (
            <li key={v.id} className="flex items-center gap-1">
              <button type="button" disabled={loading !== null} onClick={() => void show(v)} className={cn("flex min-h-[44px] min-w-0 flex-1 items-center gap-2 rounded-[var(--radius-md)] px-3 text-left text-[13.5px] font-semibold hover:bg-card-alt disabled:opacity-60", FOCUS)}>
                <span className="min-w-0 flex-1 truncate">{v.title}</span>
                {loading === v.id ? <Loader size="xs" label="Opening" /> : null}
              </button>
              <IconButton label={`Unpin ${v.title}`} size="sm" className="max-sm:h-[44px] max-sm:w-[44px]" onClick={() => void remove(v)}>
                <X size={14} />
              </IconButton>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
