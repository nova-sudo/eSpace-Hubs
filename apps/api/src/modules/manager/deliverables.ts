/**
 * What a person handed in for one goal, period by period: the files, what they
 * wrote, what the plan asked for, and the periods with nothing in them.
 * Pure: the reads are in deliverables-data.ts. Shared by the manager's page and
 * the MCP `team_deliverables` tool.
 */

import type { PublicEvidenceFile } from "../goal-evidence/files.js";
import type { RawEntry } from "../mcp/data.js";
import { everySubmission, rootPeriod, type Submission } from "../mcp/submissions.js";

/** `savedAt`: when the row was written, which is not `ts` for an entry filled in afterwards. */
export type SavedEntry = RawEntry & { savedAt: number | null };

/**
 * delivered  something is there
 * started    saved, but their own tick says it isn't finished and no file came with it
 * missing    past its date with nothing in it
 * open       begun, with time left
 */
export type DeliveryState = "delivered" | "started" | "missing" | "open";

export interface Delivery extends Omit<Submission, "files" | "dueOn"> {
  state: DeliveryState;
  /** The day it was due: the plan's own date, else the period's last day. */
  dueOn: string;
  /** When the first file came in, or the first save when there is none. */
  handedInAt: string | null;
  late: boolean;
  /** Oldest first, so a period reads in the order it was handed in. */
  files: PublicEvidenceFile[];
}

export interface Deliverables {
  /** Newest period first. */
  periods: Delivery[];
  /** Files that belong to no period. */
  otherFiles: PublicEvidenceFile[];
  counts: { delivered: number; started: number; missing: number; late: number; files: number };
}

type Obj = Record<string, unknown>;
const DAY_MS = 86_400_000;
const dayOf = (ts: number) => new Date(ts).toISOString().slice(0, 10);

export function deliverablesOf(args: {
  spec: Obj | null;
  /** Newest first. */
  entries: SavedEntry[];
  files: PublicEvidenceFile[];
  now: number;
  /** False for a goal the app measures by itself: nobody owes it a period. */
  owed: boolean;
}): Deliverables {
  const { spec, entries, now } = args;
  const files = [...args.files].sort((a, b) => a.uploadedAt.localeCompare(b.uploadedAt));
  const list = everySubmission(spec, entries, now, files, args.owed);
  const today = dayOf(now);
  // A plan without periods is one record, and every file is part of it.
  const single = list.length === 1 && list[0]!.key === "all";
  const placed = new Set<string>();

  const periods = list.map((s): Delivery => {
    const own = files.filter((f) => single || rootPeriod(f.periodKey) === s.key);
    for (const f of own) placed.add(f.id);
    const saves = entries.filter((e) => {
      const key = (e.value as { periodKey?: unknown } | null)?.periodKey;
      if (single || s.key === e.id) return true;
      return typeof key === "string" ? rootPeriod(key) === s.key : dayOf(e.ts) >= s.start && dayOf(e.ts) <= s.end;
    });
    const has = own.length + saves.length > 0;
    const dueOn = s.dueOn ?? s.end;
    const saved = saves.flatMap((e) => (e.savedAt === null ? [] : [e.savedAt]));
    const first = own[0] ? Date.parse(own[0].uploadedAt) : saved.length > 0 ? Math.min(...saved) : null;
    // An entry without periods is dated by the day it was logged for; it has no date to miss.
    const dated = s.label !== null;
    return {
      ...s,
      files: own,
      dueOn,
      state: has ? (s.done === false && own.length === 0 ? "started" : "delivered") : dueOn < today ? "missing" : "open",
      handedInAt: first === null ? null : new Date(first).toISOString(),
      late: dated && first !== null && first >= Date.parse(dueOn) + DAY_MS,
      summary: s.summary ?? (own.map((f) => f.name).join(", ").slice(0, 160) || null),
    };
  });

  const count = (state: DeliveryState) => periods.filter((p) => p.state === state).length;
  return {
    periods,
    otherFiles: files.filter((f) => !placed.has(f.id)),
    counts: {
      delivered: count("delivered"),
      started: count("started"),
      missing: count("missing"),
      late: periods.filter((p) => p.late).length,
      files: files.length,
    },
  };
}
