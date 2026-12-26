"use client";

/** One form for every claim: what happened, a link that shows it, and who gets it. */

import { useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { CLAIM_TEXT_MAX } from "@espace-devhub/shared/goal-specs";
import { Button, Field, Input, useFocusTrap } from "@/components/ui";
import { addClaim } from "./use-goal-claims";

/**
 * @param ask `{ goalId, kind, subject?, subjectLabel?, title, prompt, was? }`, or null when shut.
 *            `was` is the claim being reworded or sent again.
 */
export function ClaimDialog({ ask, onClose }) {
  if (!ask || typeof document === "undefined") return null;
  return createPortal(<Form key={`${ask.kind} ${ask.subject ?? ""}`} ask={ask} onClose={onClose} />, document.body);
}

function Form({ ask, onClose }) {
  const [text, setText] = useState(ask.was?.text ?? "");
  const [url, setUrl] = useState(ask.was?.url ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const trapRef = useFocusTrap(true);
  const errorId = useId();

  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "Escape" || busy) return;
      e.stopPropagation();
      onClose();
    };
    // Capture: a dialog underneath must not close on the same key.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [busy, onClose]);

  async function send(e) {
    e.preventDefault();
    if (busy || !text.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const { goalId, kind, subject, subjectLabel } = ask;
      const { sentTo } = await addClaim({ goalId, kind, subject, subjectLabel, text, url: url.trim() || null });
      toast.success(sentTo ? `Sent to ${sentTo}.` : "Saved. You have no manager yet, so it waits until you do.");
      onClose();
    } catch (err) {
      setError(err?.message || "Couldn't send it. Try again in a moment.");
      setBusy(false);
    }
  }

  return (
    <>
      <div className="fixed inset-0 z-[70] bg-scrim" onClick={busy ? undefined : onClose} aria-hidden="true" />
      <form
        ref={trapRef}
        role="dialog"
        aria-modal="true"
        aria-label={ask.title}
        onSubmit={send}
        className="fixed left-1/2 top-1/2 z-[71] flex max-h-[86vh] w-[min(480px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 flex-col gap-4 overflow-y-auto rounded-[var(--radius-xl)] bg-card p-6"
        style={{ boxShadow: "var(--shadow-float)" }}
      >
        <div>
          <h2 className="text-[18px] font-bold tracking-[-0.01em] text-fg">{ask.title}</h2>
          {ask.about ? <p className="mt-1 text-[13px] leading-[1.5] text-muted-fg">{ask.about}</p> : null}
        </div>
        <Field label={ask.prompt}>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={CLAIM_TEXT_MAX}
            rows={4}
            required
            aria-describedby={error ? errorId : undefined}
            className="w-full resize-y rounded-[var(--radius-lg)] border border-field-line bg-card-alt p-3.5 text-[14px] leading-[1.5] text-fg outline-none focus:ring-2 focus:ring-ink"
          />
        </Field>
        <Field label="Link that shows it, if there is one">
          <Input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" />
        </Field>
        {error ? (
          <p id={errorId} role="alert" className="text-[13px] leading-[1.5] text-peach-text">
            {error}
          </p>
        ) : null}
        <div className="flex justify-end gap-2.5">
          <Button type="button" variant="soft" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy || !text.trim()}>
            {busy ? "Sending…" : "Send to my manager"}
          </Button>
        </div>
      </form>
    </>
  );
}
