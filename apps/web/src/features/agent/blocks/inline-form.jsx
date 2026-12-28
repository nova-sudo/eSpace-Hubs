"use client";

/**
 * A form that opens inside a view, without asking the agent for it. It is the
 * same card the agent would show, so it saves through the same tools.
 */

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { Button, IconButton, Loader } from "@/components/ui";
import { CardFrame, callTool } from "../card-frame";

const NAME = { open_check_in: "Log an entry", open_tracker_setup: "Set up the tracker" };
const CARD = { open_check_in: "check-in", open_tracker_setup: "tracker-setup" };
/** A card's calls that change nothing. */
const READS = /^(open|get|list|preview|read)_/;

export function InlineForm({ id, title, form, onSay, onSaved, onClose }) {
  const [content, setContent] = useState(null);
  const [tries, setTries] = useState(0);
  const root = useRef(null);
  const asked = JSON.stringify(form);

  useEffect(() => {
    let live = true;
    const { tool, args } = JSON.parse(asked);
    setContent(null);
    void callTool(tool, args).then((result) => {
      if (live) setContent(result.isError ? { failed: true } : { resourceUri: `ui://espace-hubs/${CARD[tool]}.html`, title, toolInput: args, result });
    });
    return () => {
      live = false;
    };
  }, [asked, title, tries]);

  useEffect(() => root.current?.focus({ preventScroll: true }), [asked]);

  return (
    // The form is a card of its own, with the goal's name on it.
    <div ref={root} role="group" aria-label={`${NAME[form.tool]}: ${title}`} tabIndex={-1} className="outline-none">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h4 className="rounded-[8px] bg-bg text-[15px] font-bold">{NAME[form.tool]}</h4>
        <IconButton label="Close the form" size="sm" onClick={onClose}>
          <X size={16} aria-hidden="true" />
        </IconButton>
      </div>
        {!content ? (
          <Loader label="Opening the form" />
        ) : content.failed ? (
          <div role="alert" className="flex flex-wrap items-center gap-3 text-[13.5px]">
            The form couldn&apos;t be opened.
            <Button size="sm" variant="soft" onClick={() => setTries((n) => n + 1)}>
              Try again
            </Button>
          </div>
        ) : (
          <CardFrame id={id} content={content} onSay={onSay} onCalled={(name, ok) => ok && !READS.test(name) && onSaved?.()} />
        )}
    </div>
  );
}
