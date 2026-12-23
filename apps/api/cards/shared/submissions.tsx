/** What was submitted for a goal: one row per period, opening to every value, note and file. */

import type { ComponentChildren } from "preact";
import type { Submission, SubmissionItem, Submissions as Data } from "../../src/modules/mcp/submissions.js";
import { useDates } from "../lib/goals.js";
import { can, openLink } from "../lib/host.js";
import { Badge, Row, Rows, Section } from "../lib/ui.js";

/** Text with its web addresses as links, where the chat app can open them. */
function Linked({ text }: { text: string }) {
  if (!can.openLinks()) return <>{text}</>;
  return (
    <>
      {text.split(/(https?:\/\/[^\s<>"]*[^\s<>".,;:!?)\]'])/g).map((part, i) => i % 2 === 0 ? part : (
        <a key={i} href={part} onClick={(e) => {
          e.preventDefault();
          void openLink(part).catch(() => {});
        }}>{part.replace(/^https?:\/\/(www\.)?/, "")}</a>
      ))}
    </>
  );
}

function Field({ label, children }: { label: string; children: ComponentChildren }) {
  return (
    <div>
      <dt class="sub">{label}</dt>
      <dd class="said">{children}</dd>
    </div>
  );
}

function Item({ item }: { item: SubmissionItem }) {
  const date = useDates();
  return (
    <Row title={<Linked text={item.text} />}
      sub={[item.date && date(item.date), item.note && <Linked key="note" text={item.note} />].filter(Boolean).flatMap((x, i) => (i ? [": ", x] : [x]))}
      badge={item.done !== null && <Badge tone={item.done ? "mint" : "neutral"}>{item.done ? "Done" : "Not done"}</Badge>} />
  );
}

const updated = (n: number) => `Updated ${n === 1 ? "once" : n === 2 ? "twice" : `${n} times`} after the first save`;

function Detail({ s }: { s: Submission }) {
  return (
    <>
      {(s.due || s.fields.length > 0 || s.note || s.files.length > 0) && (
        <dl class="submitted">
          {s.due && <Field label="Due">{s.due}</Field>}
          {s.fields.map((f, i) => (
            // A tick with proof beside it: the badge already says the tick, so this is the proof.
            <Field key={i} label={f.kind === "checkbox" && !f.value ? "Backed by" : f.label}>
              {f.value && <Linked text={f.value} />}
              {f.evidence && <span class={f.value ? "sub proof" : "proof"}><Linked text={f.evidence} /></span>}
            </Field>
          ))}
          {s.note && <Field label="Note"><Linked text={s.note} /></Field>}
          {s.files.length > 0 && <Field label="Files">{s.files.map((name, i) => <span key={i} class="proof">{name}</span>)}</Field>}
        </dl>
      )}
      {s.items.length > 0 && <Rows items={s.items} initial={8} render={(item, i) => <Item key={i} item={item} />} />}
      {s.updates > 0 && <p class="hint">{updated(s.updates)}</p>}
    </>
  );
}

export function Submissions({ data: { list, earlier } }: { data: Data }) {
  const date = useDates();
  if (list.length === 0) return null;
  return (
    <Section title="What you submitted">
      <Rows items={list} initial={4} render={(s) => {
        const dates = s.start === s.end ? date(s.start) : `${date(s.start)} to ${date(s.end)}`;
        const total = s.total !== null && [s.total, s.unit].filter((x) => x !== null).join(" ");
        const label = s.label ?? dates;
        // A plan often numbers its own weeks, so a second week number would only confuse.
        const under = [
          s.title && !/^W\d/.test(s.title) && s.label,
          (s.title || s.label) && dates !== label && dates,
          s.total !== null && `${s.items.length} ${s.items.length === 1 ? "entry" : "entries"}`,
        ].filter(Boolean).join(", ");
        return (
          <Row key={s.key} title={s.title ?? (total ? `${label}: ${total}` : label)} sub={under} preview={s.summary}
            badge={s.done !== null && <Badge tone={s.done ? "mint" : "lemon"}>{s.done ? "Finished" : "Not finished"}</Badge>}
            detail={<Detail s={s} />} />
        );
      }} />
      {earlier > 0 && <p class="hint">{earlier} earlier {earlier === 1 ? "one is" : "ones are"} on the website.</p>}
    </Section>
  );
}
