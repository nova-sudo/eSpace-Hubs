"use client";

/**
 * On the Approvals page: what reports say about goals the app measures by
 * itself, each with a yes or no. A part no tool shows (on-call cover, hours
 * saved), why a number is what it is, or a defect that wasn't theirs. Nothing
 * counts until it is confirmed here, and a no needs a reason they can act on.
 */

import { useState } from "react";
import { toast } from "sonner";
import { Check, ExternalLink } from "lucide-react";
import { Avatar, Badge, Button, Card, Field } from "@/components/ui";
import { apiPost } from "@/lib/api-client";
import { waitedFor } from "./manager-format";
import { revalidateManagerData } from "./use-fetch-once";

export function ManagerClaims({ items }) {
  if (items.length === 0) return null;
  return (
    <section aria-labelledby="claims-title" className="mb-6">
      <h2 id="claims-title" className="text-[16px] font-bold tracking-[-0.01em] text-fg">
        Waiting for you to confirm
      </h2>
      <p className="mb-3 mt-1 max-w-[68ch] text-[13px] leading-[1.5] text-muted-fg">
        The app can&apos;t measure these. They count once you confirm them.
      </p>
      <div className="flex flex-col gap-3">
        {items.map((claim) => (
          <ClaimCard key={claim.id} claim={claim} />
        ))}
      </div>
    </section>
  );
}

function headline(claim) {
  if (claim.kind === "defect") return "Says this defect wasn't theirs";
  return claim.kind === "explanation" ? "Explains the number" : claim.subjectLabel;
}

function ClaimCard({ claim }) {
  const [declining, setDeclining] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const { user, goal } = claim;
  const first = user.displayName.split(" ")[0];
  const waited = waitedFor(claim.createdAt);

  async function decide(decision) {
    setBusy(true);
    const r = await apiPost(`/manager/reports/${encodeURIComponent(user.id)}/claims/${encodeURIComponent(claim.id)}/decision`, {
      decision,
      note: decision === "decline" ? note.trim() : "",
    });
    setBusy(false);
    if (!r.ok) {
      toast.error(r.error?.message || "Couldn't save your answer. Try again in a moment.");
      // Taken back or answered elsewhere: the list says what is still open.
      if (r.status === 404 || r.status === 409) void revalidateManagerData(user.id);
      return;
    }
    toast.success(decision === "confirm" ? `Confirmed. ${first} is told.` : `Sent back to ${first} with your reason.`);
    void revalidateManagerData(user.id);
  }

  return (
    <Card padding={18} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start gap-3">
        <Avatar name={user.displayName} size={32} tone="lav" />
        <div className="min-w-[200px] flex-1">
          <p className="text-[14px] font-bold leading-[1.35] text-fg">{headline(claim)}</p>
          <p className="text-[12.5px] leading-[1.45] text-muted-fg">
            {user.displayName}, {goal.title}
          </p>
        </div>
        {waited && waited !== "today" ? <Badge>waiting {waited}</Badge> : null}
      </div>
      <p className="max-w-[72ch] whitespace-pre-wrap text-[13.5px] leading-[1.55] text-fg" style={{ overflowWrap: "anywhere" }}>
        {claim.text}
      </p>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {claim.kind === "defect" && /^https?:/.test(claim.subject) ? <OutLink href={claim.subject}>{claim.subjectLabel}</OutLink> : null}
        {claim.url ? <OutLink href={claim.url}>Their link</OutLink> : null}
      </div>

      {declining ? (
        <form
          className="flex flex-col gap-2.5"
          onSubmit={(e) => {
            e.preventDefault();
            if (note.trim() && !busy) void decide("decline");
          }}
        >
          <Field label={`Why not? ${first} gets this.`}>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              autoFocus
              rows={3}
              maxLength={2000}
              className="w-full resize-y rounded-[var(--radius-lg)] border border-field-line bg-card-alt p-3.5 text-[13px] leading-relaxed text-fg outline-none focus:ring-2 focus:ring-ink"
            />
          </Field>
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={busy || !note.trim()}>
              {busy ? "Sending…" : "Don't confirm"}
            </Button>
            <Button type="button" variant="soft" size="sm" disabled={busy} onClick={() => setDeclining(false)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" disabled={busy} onClick={() => decide("confirm")}>
            <Check size={14} aria-hidden="true" />
            {busy ? "Saving…" : "Confirm"}
          </Button>
          <Button size="sm" variant="soft" disabled={busy} onClick={() => setDeclining(true)}>
            Don&apos;t confirm
          </Button>
          {claim.kind === "defect" ? <span className="text-[12.5px] text-muted-fg">Confirming takes it out of {first}&apos;s defect rate.</span> : null}
        </div>
      )}
    </Card>
  );
}

function OutLink({ href, children }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="link-target inline-flex min-w-0 items-center gap-1 text-[12.5px] font-semibold text-fg underline-offset-2 hover:underline"
    >
      <span className="truncate">{children}</span>
      <ExternalLink size={12} aria-hidden="true" className="flex-none" />
      <span className="sr-only">opens in a new tab</span>
    </a>
  );
}
