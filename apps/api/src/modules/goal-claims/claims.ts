/**
 * The rules for a claim, without a database: what may be claimed on a goal,
 * and how a claim looks to the people who read it. Tested in claims.test.ts.
 */

import {
  canDisputeDefects,
  canExplain,
  CLAIM_TEXT_MAX,
  defectKey,
  claimParts,
  type ClaimFacts,
  type ClaimKind,
} from "@espace-devhub/shared/goal-specs";
import type { GoalClaim } from "../../db/types.js";
import { HttpError } from "../../middleware/error-handler.js";

export interface ClaimInput {
  goalId: string;
  kind: ClaimKind;
  /** The part's id, or the address of the pull request that fixed the defect. */
  subject?: string;
  /** For a defect: the fix's title, as the tile shows it. */
  subjectLabel?: string;
  text: string;
  url?: string | null;
}

export interface ClaimJson extends ClaimFacts {
  id: string;
  goalId: string;
  url: string | null;
  decision: { byName: string; at: string; note: string } | null;
  createdAt: string;
}

const bad = (message: string) => new HttpError(400, "validation_error", message);

/** A web address safe to show as a link, or null when none was given. */
export function claimUrl(raw: unknown): string | null {
  if (raw === undefined || raw === null || (typeof raw === "string" && !raw.trim())) return null;
  try {
    const url = new URL(String(raw).trim());
    if (/^https?:$/.test(url.protocol) && url.href.length <= 2_000) return url.href;
  } catch {
    /* said below */
  }
  throw bad("The link must be a web address that starts with https://.");
}

/** What the claim is about, or a 400 when this goal's tracker has nothing like it. */
export function checkClaim(spec: Record<string, unknown> | null, input: ClaimInput) {
  if (!spec) throw bad("This goal has no tracker yet.");
  const text = input.text.trim();
  if (!text) throw bad("Say what your manager should confirm.");
  if (text.length > CLAIM_TEXT_MAX) throw bad(`Keep it under ${CLAIM_TEXT_MAX} characters.`);
  const base = { kind: input.kind, text, url: claimUrl(input.url) };
  if (input.kind === "part") {
    const parts = claimParts(spec);
    const part = parts.find((p) => p.id === input.subject);
    if (!part) {
      throw bad(parts.length ? `This goal can take a claim about: ${parts.map((p) => `${p.label} (${p.id})`).join(", ")}.` : "Everything this goal asks for is measured or logged, so there is nothing to claim.");
    }
    return { ...base, subject: part.id, subjectLabel: part.label };
  }
  if (input.kind === "defect") {
    if (!canDisputeDefects(spec)) throw bad("Only a goal that counts defects can have one disputed.");
    const subject = defectKey(input.subject);
    if (!subject || subject.length > 300) throw bad("Say which pull request fixed the defect.");
    return { ...base, subject, subjectLabel: (input.subjectLabel?.trim() || subject).slice(0, 300) };
  }
  if (!canExplain(spec)) throw bad("This goal isn't read from connected tools. Add a note to its entries instead.");
  return { ...base, subject: "", subjectLabel: "Explanation" };
}

export function claimToJson(c: GoalClaim): ClaimJson {
  return {
    id: c._id.toHexString(),
    goalId: c.goalId,
    kind: c.kind,
    subject: c.subject,
    subjectLabel: c.subjectLabel,
    text: c.text,
    url: c.url,
    period: c.period,
    status: c.status,
    decision: c.decision && { byName: c.decision.byName, at: c.decision.at.toISOString(), note: c.decision.note },
    createdAt: c.createdAt.toISOString(),
  };
}
