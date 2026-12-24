"use client";

/**
 * "Starred proof" sidebar card — the resurrected UI over the
 * long-orphaned evidence store (Mongo collection + 4 audited endpoints
 * + this feature's own store/hooks, all shipped and consumer-less since
 * `evidence-picker.jsx` was removed). Lets the user pin concrete
 * artifacts — recent merged PRs, closed Jira tickets — as proof, and
 * the compiled review document renders them in a "Starred proof"
 * section (markdown, preview, and PDF).
 */

import { useState } from "react";
import Link from "next/link";
import { Star, X } from "lucide-react";
import { Badge, Card, Label } from "@/components/ui";
import { useIntegrations } from "@/features/integrations";
import { useHubLink } from "@/features/hubs";
import {
  toggleEvidence,
  useEvidenceCandidates,
  useStarredEvidence,
} from "./use-evidence";

export function StarredEvidenceCard() {
  const starred = useStarredEvidence();
  const [picking, setPicking] = useState(false);
  const candidates = useEvidenceCandidates({ enabled: picking });
  const { isConnected } = useIntegrations();
  const link = useHubLink();
  const hasCodeHost = isConnected("github") || isConnected("gitlab");
  const hasJira = isConnected("jira");

  return (
    <Card data-fly className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between">
        <span className="text-[15px] font-bold text-fg">Starred proof</span>
        <Badge>{starred.length}</Badge>
      </div>

      {starred.length === 0 && !picking ? (
        <p className="text-[13px] leading-[1.5] text-muted-fg">
          Pin the PRs and tickets that prove your goals — they render as a
          &ldquo;Starred proof&rdquo; section in the compiled review.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {starred.map((s) => (
            <li key={s.id} className="flex items-center gap-2">
              <span className="min-w-0 flex-1 text-[13px] leading-[1.45]">
                {s.ref ? (
                  <Badge className="mr-1.5 font-mono">{s.ref}</Badge>
                ) : null}
                <span className="text-fg">{s.title || "(untitled)"}</span>
                {s.date ? <span className="ml-1.5 text-muted-fg">{s.date}</span> : null}
              </span>
              <button
                type="button"
                onClick={() => toggleEvidence(s)}
                aria-label={`Remove ${s.ref || s.title} from starred proof`}
                className="shrink-0 text-muted-fg hover:text-peach-text"
              >
                <X size={13} />
              </button>
            </li>
          ))}
        </ul>
      )}

      {picking ? (
        <div className="border-t border-line pt-3">
          <Label className="mb-2 block">Recent work</Label>
          {candidates.length === 0 ? (
            !hasCodeHost && !hasJira ? (
              <p className="text-[12.5px] leading-[1.5] text-muted-fg">
                Recent merged PRs and closed tickets show up here once a
                provider is connected.{" "}
                <Link
                  href={link("/settings?tab=integrations")}
                  className="font-bold text-fg hover:underline"
                >
                  Connect GitHub / GitLab or Jira
                </Link>
              </p>
            ) : (
              <p className="text-[12.5px] text-muted-fg">
                Nothing new to add — recent merged PRs and closed tickets show
                up here.
              </p>
            )
          ) : (
            <ul className="flex max-h-52 flex-col gap-1 overflow-y-auto pr-1">
              {candidates.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => toggleEvidence(c)}
                    className="flex w-full items-start gap-2 rounded-[var(--radius-md)] px-1.5 py-1.5 text-left hover:bg-card-alt"
                  >
                    <Star size={12} className="mt-0.5 shrink-0 text-dim-fg" aria-hidden="true" />
                    <span className="min-w-0 flex-1 text-[13px] leading-[1.4]">
                      {c.ref ? <span className="mr-1.5 font-mono text-muted-fg">{c.ref}</span> : null}
                      <span className="text-fg">{c.title || "(untitled)"}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}

      <button
        type="button"
        onClick={() => setPicking((v) => !v)}
        className="link-target self-start text-[12.5px] font-bold text-fg hover:underline"
      >
        {picking ? "Done" : "+ Add proof"}
      </button>
    </Card>
  );
}
