"use client";

/** One period open: the file itself, and beside it what was asked, what they wrote and a place to answer. */

import { useId, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ChevronLeft, ChevronRight, Download } from "lucide-react";
import { Badge, Button, Card, IconButton, Label } from "@/components/ui";
import { evidenceFileUrl, formatBytes } from "@/features/goal-widgets";
import { cn } from "@/lib/cn";
import { useReportNotes } from "../use-report-notes";
import { FileReader } from "./file-view";
import { day, periodBadge, periodMeta, titleOf, withLinks } from "./model";

function Linked({ text }) {
  return withLinks(text).map((part, i) =>
    part.href ? (
      <a key={i} href={part.href} target="_blank" rel="noreferrer noopener" className="font-bold text-fg underline">
        {part.text}
      </a>
    ) : (
      part.text
    ),
  );
}

function Part({ title, children }) {
  return (
    <section>
      <Label>{title}</Label>
      <div className="mt-1.5 whitespace-pre-line text-[13.5px] leading-[1.6] text-fg [overflow-wrap:anywhere]">{children}</div>
    </section>
  );
}

function Wrote({ period }) {
  const fields = period.fields.filter((f) => f.value || f.evidence);
  if (fields.length + period.items.length === 0 && !period.note) return null;
  return (
    <div className="grid gap-3">
      {fields.map((f, i) => (
        <div key={i}>
          <div className="text-[12px] font-bold text-muted-fg">{f.label}</div>
          {f.value ? <div><Linked text={f.value} /></div> : null}
          {f.evidence ? <div className={f.value ? "text-muted-fg" : undefined}><Linked text={f.evidence} /></div> : null}
        </div>
      ))}
      {period.items.map((x, i) => (
        <div key={`i${i}`}>
          {x.date ? <span className="text-muted-fg">{day(x.date)}: </span> : null}
          <Linked text={x.text} />
          {x.done === null ? null : <span className="text-muted-fg">{x.done ? " (done)" : " (not done)"}</span>}
          {x.note ? <span className="text-muted-fg">. <Linked text={x.note} /></span> : null}
        </div>
      ))}
      {period.note ? <div><Linked text={period.note} /></div> : null}
    </div>
  );
}

/** Saved as a 1:1 note shared with them, so it also stands under Notes on their board. */
function Comment({ period, file, goal, userId, firstName }) {
  const { create } = useReportNotes(userId);
  const id = useId();
  const [text, setText] = useState("");
  const [state, setState] = useState("idle");
  const send = async (e) => {
    e.preventDefault();
    if (!text.trim() || state === "sending") return;
    setState("sending");
    const about = [goal.title, titleOf(period), file?.name].filter(Boolean).join(", ");
    const r = await create(`About ${about}:\n${text.trim()}`, "shared-with-report");
    if (r.ok) setText("");
    setState(r.ok ? "sent" : "failed");
  };
  return (
    <form onSubmit={send} className="grid gap-2.5 border-t border-line pt-4">
      <label htmlFor={id} className="text-[13px] font-bold text-fg">
        {period.state === "missing" ? `Ask ${firstName} what happened` : `Comment for ${firstName}`}
      </label>
      <textarea
        id={id}
        rows={3}
        maxLength={9000}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          if (state !== "sending") setState("idle");
        }}
        className="w-full resize-y rounded-[var(--radius-lg)] border border-field-line bg-card-alt p-3.5 text-[13px] leading-[1.55] text-fg outline-none focus:ring-2 focus:ring-ink"
      />
      <Button type="submit" size="sm" className="justify-self-start" disabled={!text.trim() || state === "sending"}>
        {state === "sending" ? "Sending…" : `Share with ${firstName}`}
      </Button>
      <p role="status" className={cn("text-[12.5px]", state === "failed" ? "text-peach-text" : "text-muted-fg")}>
        {state === "sent"
          ? `Shared. ${firstName} can read it with your other shared notes.`
          : state === "failed"
            ? "That wasn't saved. Try again."
            : ""}
      </p>
    </form>
  );
}

function FileRow({ file, open, href }) {
  return (
    <li className={cn("flex items-center gap-2 rounded-[var(--radius-lg)] p-1.5 pl-3.5", open ? "bg-sky text-sky-ink" : "bg-card-alt text-fg")}>
      <Link href={href} replace scroll={false} aria-current={open ? "true" : undefined} className="min-w-0 flex-1 py-1">
        <span className="block truncate text-[13px] font-bold">{file.name}</span>
        <span className={cn("block text-[12px]", open ? "" : "text-muted-fg")}>{`${formatBytes(file.size)}, added ${day(file.uploadedAt)}`}</span>
      </Link>
      <a
        href={evidenceFileUrl(file.id)}
        download={file.name}
        aria-label={`Download ${file.name}`}
        title="Download"
        className="inline-flex h-11 w-11 flex-none items-center justify-center rounded-full hover:opacity-70"
      >
        <Download size={16} aria-hidden="true" />
      </a>
    </li>
  );
}

export function DeliverableReader({ period, file, periods, goal, userId, firstName, backHref, hrefOf }) {
  const at = periods.findIndex((p) => p.key === period.key);
  // Newest first in the list, so the previous piece in time is the next row.
  const step = (to, label, Icon) => {
    const p = periods[to];
    const icon = <Icon size={18} aria-hidden="true" />;
    return p ? (
      <Link href={hrefOf(p)} replace aria-label={`${label}: ${titleOf(p)}`} title={titleOf(p)} className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-card text-fg hover:bg-card-alt">
        {icon}
      </Link>
    ) : (
      <IconButton label={label} disabled className="h-11 w-11 opacity-40">{icon}</IconButton>
    );
  };
  const badge = periodBadge(period);
  const wrote = <Wrote period={period} />;
  const saidSomething = period.fields.some((f) => f.value || f.evidence) || period.items.length > 0 || period.note;

  return (
    <>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <Button as={Link} href={backHref} variant="ghost" size="sm"><ArrowLeft size={14} /> {`Everything from ${firstName}`}</Button>
        <div className="flex items-center gap-2">
          <span className="mr-1 text-[13px] text-muted-fg">{`${periods.length - at} of ${periods.length}`}</span>
          {step(at + 1, "Earlier", ChevronLeft)}
          {step(at - 1, "Later", ChevronRight)}
        </div>
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section aria-label={file ? file.name : "What was handed in"} className="flex min-h-[420px] min-w-0 flex-col rounded-[var(--radius-xl)] bg-card-alt p-3 sm:p-6">
          {file ? (
            <FileReader key={file.id} file={file} userId={userId} />
          ) : saidSomething ? (
            <div className="mx-auto my-auto w-full max-w-[70ch] rounded-[var(--radius-lg)] bg-card p-6 text-[15px] leading-[1.65] text-fg sm:p-9">{wrote}</div>
          ) : (
            <p className="m-auto px-5 py-20 text-center text-[15px] font-bold text-fg">
              {period.state === "missing" ? "Nothing was handed in for this one." : period.state === "open" ? "Nothing handed in yet." : "Marked as done, with no file or note."}
            </p>
          )}
        </section>
        <Card padding={20} className="lg:sticky lg:top-24">
          <div className="grid gap-5">
            <div>
              <h1 className="text-[20px] font-extrabold leading-[1.25] tracking-[-0.02em] text-fg">{titleOf(period)}</h1>
              <p className="mt-1 text-[12.5px] text-muted-fg">
                {[periodMeta({ ...period, files: [] }), period.handedInAt ? `handed in ${day(period.handedInAt)}` : null].filter(Boolean).join(", ")}
              </p>
              {badge ? <Badge tone={badge.tone} className="mt-2.5">{badge.label}</Badge> : null}
            </div>
            {period.due ? <Part title="What the plan asked for">{period.due}</Part> : null}
            {file && saidSomething ? <Part title={`What ${firstName} wrote`}>{wrote}</Part> : null}
            {period.files.length > 0 ? (
              <section>
                <Label>{period.files.length === 1 ? "The file" : "The files"}</Label>
                <ul className="mt-2 grid gap-1.5">
                  {period.files.map((f) => <FileRow key={f.id} file={f} open={f.id === file?.id} href={hrefOf(period, f)} />)}
                </ul>
              </section>
            ) : null}
            <Comment key={period.key} period={period} file={file} goal={goal} userId={userId} firstName={firstName} />
          </div>
        </Card>
      </div>
    </>
  );
}
