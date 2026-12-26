/**
 * The parts of a scorecard that are logged by hand. Each keeps its entries
 * under an id of its own (`<goal>::sc0`), like the website, so logging one is
 * logging a small goal. No IO.
 */

import { handLoggedParts, type HandLoggedPart } from "@espace-devhub/shared/goal-specs";
import { z } from "zod";
import { HttpError } from "../../middleware/error-handler.js";
import type { RawEntry } from "./data.js";

type Obj = Record<string, unknown>;

/** Which hand-logged part of a scorecard a call is about. */
export const partArg = z
  .union([z.number().int().min(1).max(10), z.string().trim().min(1).max(200)])
  .optional()
  .describe("Only for a scorecard: the part's number or name from howToLog.parts.");

/** A part as a tracker of its own. */
export function partSpec(part: HandLoggedPart): Obj {
  const { widget, kind, manual } = part.component;
  return { goalId: part.id, title: part.label, widget, kind: kind ?? "manual", manual: manual ?? null };
}

export interface LogTarget {
  /** Where the entry goes: the goal itself, or the part's own id. */
  goalId: string;
  spec: Obj | null;
  /** The part's name; null for the goal itself. */
  part: string | null;
}

const named = (parts: HandLoggedPart[]) => parts.map((p) => `${p.index + 1} (${p.label})`).join(" or ");

/** Which record a call logs to. On a scorecard, `part` is a part's number or name; one hand-logged part needs neither. */
export function logTarget(spec: Obj | null, goalId: string, part?: string | number): LogTarget {
  const parts = handLoggedParts(spec, goalId);
  if (part === undefined && parts.length === 0) return { goalId, spec, part: null };
  if (parts.length === 0) throw new HttpError(400, "validation_error", "This goal has no parts to log one by one. Leave part out.");
  const asked = String(part ?? "").trim().toLowerCase();
  const found = part === undefined
    ? parts.length === 1 ? parts[0] : undefined
    : parts.find((p) => String(p.index + 1) === asked || p.label.toLowerCase() === asked);
  if (!found) {
    throw new HttpError(400, "validation_error", `Say which part to log: ${named(parts)}. The other parts are measured from connected tools.`);
  }
  return { goalId: found.id, spec: partSpec(found), part: found.label };
}

/** The entries of one record, out of a goal's. */
export const entriesOf = (target: LogTarget, entries: RawEntry[]): RawEntry[] =>
  target.part === null ? entries : entries.filter((e) => e.goalId === target.goalId);
