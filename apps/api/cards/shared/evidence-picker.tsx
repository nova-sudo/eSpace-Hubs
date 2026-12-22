/** Star merged pull requests as evidence, each with an optional note. */

import { useState } from "preact/hooks";
import type { WorkItem } from "../../src/modules/mcp/recent-work.js";
import {
  ActionButton, Footer, Message, PickList, Saved, Section, TextField,
  callTool, can, tellAssistant, useAction, useCard, useDates,
} from "../lib/index.js";

export interface PickerData {
  heading: string;
  days: number;
  items: Array<WorkItem & { starred: boolean; impact: string }>;
  problem: string | null;
}

/** star_evidence takes this many at once. */
const MAX_PICKS = 50;

export const alreadyStarred = (data: PickerData) => data.items.filter((i) => i.starred).length;

export function EvidencePicker({ data, notes: askNotes = true, onStarred }: {
  data: PickerData;
  /** Ask what each one achieved here. Off when a later step does. */
  notes?: boolean;
  onStarred?: () => void;
}) {
  const { canWrite } = useCard();
  const date = useDates();
  const [picked, setPicked] = useState<string[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [starred, setStarred] = useState<string[]>([]);
  const open = data.items.filter((i) => !i.starred && !starred.includes(i.id));
  const already = data.items.length - open.length;
  const chosen = open.filter((i) => picked.includes(i.id));

  const save = useAction(async () => {
    await callTool("star_evidence", {
      items: chosen.map((i) => ({ id: i.id, ref: i.ref, title: i.title || i.ref, date: i.mergedAt, impact: notes[i.id] || undefined })),
    });
    void tellAssistant(`Starred as evidence: ${chosen.map((i) => `${i.ref} ${i.title}`).join("; ")}.`);
    setStarred((s) => [...s, ...chosen.map((i) => i.id)]);
    setPicked([]);
    onStarred?.();
  });

  return (
    <>
      {data.problem && <Message tone="lemon">{data.problem}</Message>}
      {starred.length > 0 && <Saved title={`${starred.length} starred as evidence`} />}
      {open.length === 0 && !data.problem && <p class="empty">{already > 0 ? "Everything here is starred." : "Nothing merged in this time."}</p>}
      {open.length > 0 && (
        <PickList label="Pull requests" selected={picked} onChange={(ids) => { save.reset(); setPicked(ids); }}
          items={open.map((i) => ({ id: i.id, label: i.title || i.ref, hint: [i.repo, i.ref, date(i.mergedAt)].filter(Boolean).join(" · ") }))} />
      )}
      {askNotes && chosen.length > 0 && (
        <Section title="What did it achieve? Optional">
          {chosen.slice(0, MAX_PICKS).map((i) => (
            <TextField key={i.id} label={i.title || i.ref} value={notes[i.id] ?? ""} maxLength={4000}
              onChange={(v) => setNotes((n) => ({ ...n, [i.id]: v }))} />
          ))}
        </Section>
      )}
      {open.length > 0 && (canWrite && can.callTools() ? (
        <Footer>
          <ActionButton action={{ ...save, done: false }} disabled={chosen.length === 0 || chosen.length > MAX_PICKS}>
            {chosen.length > MAX_PICKS ? `Pick up to ${MAX_PICKS}` : chosen.length > 0 ? `Star ${chosen.length}` : "Star as evidence"}
          </ActionButton>
        </Footer>
      ) : (
        <Message>Tell the assistant which ones to star.</Message>
      ))}
    </>
  );
}
