"use client";

/**
 * Under an automatic goal's number: what its setup still needs from the
 * person, and what they told their manager about the parts no tool can show.
 * Nothing here for a goal that is complete and has nothing to claim.
 */

import { useState } from "react";
import { toast } from "sonner";
import { ExternalLink } from "lucide-react";
import { Badge, Button } from "@/components/ui";
import { ClaimDialog, canExplain, claimParts, claimState, goalNeeds, useGoalClaims, withdrawClaim } from "@/features/goal-claims";

/** A widget with nothing to show already says why, so only a scorecard repeats what blocks its parts. */
const worthSaying = (spec) => (need) => need.fix === "settings" && (spec.widget === "SCORECARD" || !need.blocking || Boolean(need.environment));

export function GoalAsks({ spec, goalId, onEditSetup }) {
  const { claims } = useGoalClaims(goalId);
  const [ask, setAsk] = useState(null);
  const parts = claimParts(spec);
  const explains = canExplain(spec);
  const needs = onEditSetup ? goalNeeds(spec).filter(worthSaying(spec)) : [];
  if (needs.length === 0 && parts.length === 0 && !explains) return null;

  const explanations = claims.filter((c) => c.kind === "explanation");
  const askPart = (part, was) =>
    setAsk({ goalId, kind: "part", subject: part.id, title: part.label, prompt: part.ask, about: "No connected tool shows this, so your manager confirms it.", was });
  const askWhy = () =>
    setAsk({
      goalId, kind: "explanation", title: "Explain this number", prompt: "What should your manager know about it?",
      about: "The number stays as it is. Your words are shown next to it once your manager confirms them.",
    });

  return (
    <div className="mt-3 flex flex-col gap-1.5">
      {needs.length ? (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-[var(--radius-lg)] bg-lemon p-3 text-lemon-ink">
          <div className="min-w-[180px] flex-1 text-[12.5px] leading-[1.45]">
            <strong>Still needed from you</strong>
            <ul>
              {needs.map((n) => (
                <li key={n.text}>{n.text}</li>
              ))}
            </ul>
          </div>
          <Button size="sm" variant="soft" onClick={onEditSetup}>
            Add it
          </Button>
        </div>
      ) : null}

      {parts.map((part) => {
        const claim = claims.find((c) => c.kind === "part" && c.subject === part.id);
        return claim ? (
          <ClaimRow key={part.id} title={part.label} claim={claim} onReword={() => askPart(part, claim)} />
        ) : (
          <Row key={part.id} title={part.label} text="Not measured. Tell your manager and they confirm it.">
            <Button size="sm" variant="ghost" onClick={() => askPart(part)}>
              Add
            </Button>
          </Row>
        );
      })}
      {explanations.map((c) => (
        <ClaimRow key={c.id} title="Your explanation" claim={c} />
      ))}
      {explains ? (
        <Button size="sm" variant="ghost" className="-ml-3.5 self-start" onClick={askWhy}>
          Explain this number
        </Button>
      ) : null}
      <ClaimDialog ask={ask} onClose={() => setAsk(null)} />
    </div>
  );
}

function Row({ title, badge, text, children }) {
  return (
    <div className="flex flex-wrap items-center gap-x-1 gap-y-1 py-1">
      <div className="min-w-[200px] flex-1">
        <p className="flex flex-wrap items-center gap-2 text-[13px] font-bold text-fg">
          {title}
          {badge}
        </p>
        <p className="text-[12.5px] leading-[1.45] text-muted-fg" style={{ overflowWrap: "anywhere" }}>
          {text}
        </p>
      </div>
      <div className="flex flex-none items-center">{children}</div>
    </div>
  );
}

function ClaimRow({ title, claim, onReword }) {
  const [busy, setBusy] = useState(false);
  const { tone, label } = claimState(claim);
  const takeBack = async () => {
    setBusy(true);
    try {
      await withdrawClaim(claim.id);
    } catch (err) {
      toast.error(err?.message || "Couldn't take it back.");
    }
    setBusy(false);
  };
  const said = claim.status === "declined" && claim.decision?.note ? `${claim.decision.byName}: ${claim.decision.note}` : claim.text;
  return (
    <Row title={title} badge={<Badge tone={tone}>{label}</Badge>} text={said}>
      {claim.url ? (
        <a
          href={claim.url}
          target="_blank"
          rel="noreferrer"
          className="link-target inline-flex items-center gap-1 text-[12px] font-semibold text-muted-fg hover:text-fg"
        >
          Link <ExternalLink size={12} aria-hidden="true" />
          <span className="sr-only">for {title}, opens in a new tab</span>
        </a>
      ) : null}
      {onReword && claim.status !== "confirmed" ? (
        <Button size="sm" variant="ghost" onClick={onReword}>
          {claim.status === "declined" ? "Send again" : "Edit"}
        </Button>
      ) : null}
      {claim.status !== "confirmed" ? (
        <Button size="sm" variant="ghost" disabled={busy} onClick={takeBack}>
          {claim.status === "declined" ? "Remove" : "Take back"}
        </Button>
      ) : null}
    </Row>
  );
}
