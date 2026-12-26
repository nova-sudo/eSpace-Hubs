/**
 * The decisions a manager makes about one report's goal: grade it, answer a
 * disputed grade, approve or send back its tracker. The approvals and grading
 * cards use these, and so can any card that shows a report's goal. Each one
 * renders nothing when the connection can't act for the team.
 *
 * onDone gets a sentence saying what was saved ("Graded ... "); the assistant
 * has already been told.
 */

import { useState } from "preact/hooks";
import type { ApprovalsData, Levels } from "../../src/modules/mcp/manager-action-views.js";
import {
  ActionButton,
  Badge,
  Button,
  Choice,
  Footer,
  Message,
  Section,
  TextArea,
  TierBadge,
  TierPicker,
  TIERS,
  ToolView,
  callTool,
  can,
  openLink,
  tellAssistant,
  useAction,
  useCard,
  useDates,
  type Tier,
} from "../lib/index.js";

export type Approval = ApprovalsData["approvals"][number];

type OnDone = (summary: string) => void;

export const useCanManage = () => useCard().canWriteTeam && can.callTools();

const tierLabel = (t: Tier) => TIERS.find((x) => x.value === t)!.label;

export const waited = (days: number | null) =>
  days === null ? null : days === 0 ? "since today" : `for ${days} ${days === 1 ? "day" : "days"}`;

function report(summary: string, onDone: OnDone) {
  void tellAssistant(summary);
  onDone(summary);
}

/** Tap a common reason to fill the note, then edit it if needed. */
function ReasonField({ label, reasons, value, onChange, hint }: {
  label: string;
  reasons: readonly string[];
  value: string;
  onChange: (v: string) => void;
  hint?: string;
}) {
  return (
    <>
      <Choice label={label} options={reasons.map((r) => ({ value: r, label: r }))} value={value} onChange={onChange} />
      <TextArea label="In your words" hint={hint} value={value} onChange={onChange} maxLength={2000} rows={2} />
    </>
  );
}

// ─── grade ───────────────────────────────────────────────────────────

export function GradeGoal({ userId, goalId, personName, goalTitle, current, criteria, onDone }: {
  userId: string;
  goalId: string;
  personName: string;
  goalTitle: string;
  /** The grade on file, when changing one. */
  current?: { tier: Tier; note?: string | null; period?: string } | null;
  criteria?: Levels | null;
  onDone: OnDone;
}) {
  const canManage = useCanManage();
  const [tier, setTier] = useState<Tier | null>(current?.tier ?? null);
  const [note, setNote] = useState(current?.note ?? "");
  const save = useAction(async () => {
    await callTool("set_goal_grade", {
      user_id: userId,
      goal_id: goalId,
      tier,
      note,
      ...(current?.period ? { period: current.period } : {}),
    });
    report(`Graded ${personName}'s "${goalTitle}": ${tierLabel(tier!)}.`, onDone);
  });
  if (!canManage) return null;
  const same = tier === (current?.tier ?? null) && note.trim() === (current?.note ?? "").trim();
  return (
    <>
      <TierPicker value={tier} onChange={setTier} criteria={criteria ?? undefined} label="Your grade" />
      <TextArea label="Note (optional)" hint={`${personName} sees the grade and this note right away.`}
        value={note} onChange={setNote} maxLength={4000} rows={2} />
      <Footer>
        <ActionButton action={save} disabled={!tier || same} doneLabel="Saved">
          {tier ? `Save as ${tierLabel(tier)}` : "Pick a grade"}
        </ActionButton>
      </Footer>
    </>
  );
}

// ─── a claim ─────────────────────────────────────────────────────────

const DECLINE_REASONS = [
  "I can't see this from what you linked. Add something that shows it.",
  "This needs a date or a number.",
  "Let's go through it in our next 1:1.",
] as const;

export interface ClaimToAnswer {
  id: string;
  user: { id: string; name: string };
  goal: { id: string; title: string };
  kind: "part" | "explanation" | "defect";
  about: string;
  fix: string | null;
  text: string;
  url: string | null;
}

/** What someone says about a goal the app measures, and the manager's yes or no. */
export function AnswerClaim({ claim, onDone }: { claim: ClaimToAnswer; onDone: OnDone }) {
  const canManage = useCanManage();
  const [declining, setDeclining] = useState(false);
  const [note, setNote] = useState("");
  const { user, goal } = claim;
  const about = claim.kind === "explanation" ? "explanation" : claim.kind === "defect" ? `defect "${claim.about}"` : claim.about.toLowerCase();
  const send = (decision: "confirm" | "decline") => async () => {
    await callTool("decide_claim", { user_id: user.id, claim_id: claim.id, decision, note });
    report(`${decision === "confirm" ? "Confirmed" : "Didn't confirm"} ${user.name}'s ${about} on "${goal.title}".`, onDone);
  };
  const confirm = useAction(send("confirm"));
  const decline = useAction(send("decline"));
  const link = (url: string, label: string) =>
    can.openLinks() ? <button type="button" class="more" onClick={() => void openLink(url)}>{label}</button> : <p class="row-sub">{url}</p>;
  return (
    <>
      <p>{claim.text}</p>
      {claim.fix && link(claim.fix, "Open the fix")}
      {claim.url && link(claim.url, "Open their link")}
      {claim.kind === "defect" && <p class="hint">If you confirm it, this fix stops counting as {user.name}'s defect.</p>}
      {canManage && (declining ? (
        <>
          <ReasonField label="Why not?" reasons={DECLINE_REASONS} value={note} onChange={setNote} hint={`${user.name} gets this note.`} />
          <Footer>
            <ActionButton action={decline} disabled={!note.trim()} doneLabel="Sent">Don't confirm</ActionButton>
            <Button kind="secondary" disabled={decline.busy} onClick={() => setDeclining(false)}>Cancel</Button>
          </Footer>
        </>
      ) : (
        <Footer>
          <ActionButton action={confirm} doneLabel="Confirmed">Confirm</ActionButton>
          <Button kind="secondary" disabled={confirm.busy || confirm.done} onClick={() => setDeclining(true)}>Don't confirm</Button>
        </Footer>
      ))}
    </>
  );
}

// ─── disputed grade ──────────────────────────────────────────────────

const KEEP_REASONS = [
  "The evidence doesn't reach the next level yet.",
  "Let's go through it in our next 1:1.",
  "I looked again and the grade fits the agreed levels.",
] as const;

export function AnswerDispute({ userId, goalId, personName, goalTitle, current, dispute, gradeId, criteria, onDone }: {
  userId: string;
  goalId: string;
  personName: string;
  goalTitle: string;
  current: { tier: Tier; note?: string | null };
  /** What the report wrote when they disagreed. */
  dispute: string | null;
  gradeId: string | null;
  criteria?: Levels | null;
  onDone: OnDone;
}) {
  const canManage = useCanManage();
  const [answer, setAnswer] = useState<"keep" | "change" | null>(null);
  const [tier, setTier] = useState<Tier | null>(null);
  const [note, setNote] = useState("");
  const save = useAction(async () => {
    await callTool("answer_grade_dispute", {
      user_id: userId,
      goal_id: goalId,
      answer,
      note,
      ...(answer === "change" ? { tier } : {}),
      ...(gradeId ? { grade_id: gradeId } : {}),
    });
    report(
      answer === "keep"
        ? `Kept ${personName}'s "${goalTitle}" at ${tierLabel(current.tier)} and sent the reason.`
        : `Changed ${personName}'s "${goalTitle}" from ${tierLabel(current.tier)} to ${tierLabel(tier!)}.`,
      onDone,
    );
  });
  const others = TIERS.filter((t) => t.value !== current.tier).map((t) => ({ ...t, hint: criteria?.[t.value] ?? undefined }));
  return (
    <>
      <Message tone="lemon">
        {dispute ? `${personName}: "${dispute}"` : `${personName} disagreed without giving a reason.`}
      </Message>
      {current.note && <p class="hint">The note on the grade: "{current.note}"</p>}
      {canManage && (
        <>
          <Choice
            label="Your answer"
            options={[
              { value: "keep", label: `Keep ${tierLabel(current.tier)}` },
              { value: "change", label: "Change the grade" },
            ]}
            value={answer}
            onChange={(a) => {
              setAnswer(a);
              setNote("");
            }}
          />
          {answer === "keep" && (
            <ReasonField label="Why it stays" reasons={KEEP_REASONS} value={note} onChange={setNote} hint={`${personName} gets this as your answer.`} />
          )}
          {answer === "change" && (
            <>
              <Choice label="New grade" options={others} value={tier} onChange={setTier} stacked={!!criteria} />
              <TextArea label="Note (optional)" value={note} onChange={setNote} maxLength={4000} rows={2} />
            </>
          )}
          {answer && (
            <Footer>
              <ActionButton action={save} disabled={answer === "keep" ? !note.trim() : !tier} doneLabel="Sent">
                {answer === "keep" ? "Send answer" : tier ? `Change to ${tierLabel(tier)}` : "Pick a grade"}
              </ActionButton>
            </Footer>
          )}
        </>
      )}
    </>
  );
}

// ─── tracker approval ────────────────────────────────────────────────

const SEND_BACK_REASONS = [
  "Make the levels measurable.",
  "The levels are too easy to reach.",
  "The levels are out of reach.",
  "Change how often it's filled in.",
  "Add what counts as evidence.",
] as const;

/** One pending tracker, looked up by its goal. For a card that has only the ids. */
export function ReviewApproval({ userId, goalId, onDone }: { userId: string; goalId: string; onDone: OnDone }) {
  if (!useCanManage()) return null;
  return (
    <ToolView<ApprovalsData> tool="list_approvals">
      {(data) => {
        const item = data.approvals.find((a) => a.user.id === userId && a.goal.id === goalId);
        return item ? <ApprovalReview item={item} onDone={onDone} /> : <Message>This tracker isn't waiting for approval any more.</Message>;
      }}
    </ToolView>
  );
}

/** The plan being approved, and the decision. Read-only connections see the plan alone. */
export function ApprovalReview({ item, onDone }: { item: Approval; onDone: OnDone }) {
  const canManage = useCanManage();
  const [mode, setMode] = useState<"view" | "levels" | "send_back">("view");
  const [levels, setLevels] = useState<Partial<Levels>>({});
  const [perPeriod, setPerPeriod] = useState<Partial<Levels>>({});
  const [note, setNote] = useState("");
  const name = item.user.name;
  const edited = { ...changes(item.levels, levels) };
  const editedPeriod = { ...changes(item.levelsPerPeriod, perPeriod) };
  const nEdited = Object.keys(edited).length + Object.keys(editedPeriod).length;

  const approve = useAction(async () => {
    await callTool("decide_approval", {
      user_id: item.user.id,
      goal_id: item.goal.id,
      decision: "approve",
      ...(Object.keys(edited).length ? { levels: edited } : {}),
      ...(Object.keys(editedPeriod).length ? { levels_per_period: editedPeriod } : {}),
    });
    report(`Approved ${name}'s tracker for "${item.goal.title}"${nEdited ? " with your changes to the levels" : ""}.`, onDone);
  });
  const sendBack = useAction(async () => {
    await callTool("decide_approval", { user_id: item.user.id, goal_id: item.goal.id, decision: "send_back", note });
    report(`Sent ${name}'s tracker for "${item.goal.title}" back with your note.`, onDone);
  });

  if (mode === "send_back") {
    return (
      <>
        <ReasonField label="What should change?" reasons={SEND_BACK_REASONS} value={note} onChange={setNote} hint={`${name} gets this note.`} />
        <Footer>
          <ActionButton action={sendBack} disabled={!note.trim()} doneLabel="Sent">Send back</ActionButton>
          <Button kind="secondary" disabled={sendBack.busy} onClick={() => setMode("view")}>Cancel</Button>
        </Footer>
      </>
    );
  }

  const hasLevels = Boolean(item.levels || item.levelsPerPeriod);
  return (
    <>
      <PlanSummary item={item} />
      {mode === "levels" ? (
        <>
          {item.levels && <LevelFields title="Levels" base={item.levels} edits={levels} onChange={setLevels} />}
          {item.levelsPerPeriod && (
            <LevelFields title="Levels each period" base={item.levelsPerPeriod} edits={perPeriod} onChange={setPerPeriod} />
          )}
        </>
      ) : (
        <>
          {item.levels && <LevelList title="Levels" levels={item.levels} />}
          {item.levelsPerPeriod && <LevelList title="Levels each period" levels={item.levelsPerPeriod} />}
          {canManage && hasLevels && (
            <button type="button" class="more" onClick={() => setMode("levels")}>Adjust the levels</button>
          )}
        </>
      )}
      {canManage && (
        <Footer>
          <ActionButton action={approve} doneLabel="Approved">{nEdited ? "Approve with changes" : "Approve"}</ActionButton>
          <Button kind="secondary" disabled={approve.busy || approve.done} onClick={() => setMode("send_back")}>Send back</Button>
        </Footer>
      )}
    </>
  );
}

/** Only the rows that really differ. A row emptied by mistake keeps its old text. */
function changes(base: Levels | null, edits: Partial<Levels>): Partial<Levels> {
  return Object.fromEntries(
    Object.entries(edits).filter(([k, v]) => v?.trim() && v.trim() !== (base?.[k as Tier] ?? "").trim()),
  );
}

function PlanSummary({ item }: { item: Approval }) {
  const date = useDates();
  const shown = item.periods.slice(0, 4);
  return (
    <>
      <Section title={item.cadence ? `Filled in ${item.cadence}` : "What they fill in"}>
        <ul class="rows">
          {item.fields.map((f, i) => <li key={i} class="row-sub">{f.label}</li>)}
        </ul>
        {item.fields.length === 0 && <p class="hint">Nothing to fill in by hand.</p>}
      </Section>
      {item.automatic.length > 0 && (
        <Section title="Read automatically">
          {item.automatic.map((a, i) => <p key={i} class="row-sub">{a.description}</p>)}
        </Section>
      )}
      {item.periods.length > 0 && (
        <Section title={`${item.periods.length} periods planned`}>
          {shown.map((p, i) => <p key={i} class="row-sub">{p.label}{p.dueAt ? `, due ${date(p.dueAt)}` : ""}</p>)}
          {item.periods.length > shown.length && <p class="hint">and {item.periods.length - shown.length} more</p>}
        </Section>
      )}
    </>
  );
}

function LevelList({ title, levels }: { title: string; levels: Levels }) {
  return (
    <Section title={title}>
      <ul class="rows">
        {TIERS.filter((t) => levels[t.value]).map((t) => (
          <li key={t.value} class="row">
            <div class="row-line">
              <span class="grow">{levels[t.value]}</span>
              <TierBadge tier={t.value} />
            </div>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function LevelFields({ title, base, edits, onChange }: {
  title: string;
  base: Levels;
  edits: Partial<Levels>;
  onChange: (next: Partial<Levels>) => void;
}) {
  return (
    <Section title={title} right={<Badge>Editing</Badge>}>
      {TIERS.map((t) => (
        <TextArea key={t.value} label={t.label} rows={2} maxLength={2000} value={edits[t.value] ?? base[t.value] ?? ""}
          onChange={(v) => onChange({ ...edits, [t.value]: v })} />
      ))}
    </Section>
  );
}

// ─── a list of decisions ─────────────────────────────────────────────

/**
 * Drops an item the moment it is decided, then reloads the list behind it.
 * `last` is the sentence to show for the latest decision.
 */
export function useDecided() {
  const { refresh } = useCard();
  const [state, setState] = useState<{ keys: string[]; last: string | null }>({ keys: [], last: null });
  return {
    last: state.last,
    has: (key: string) => state.keys.includes(key),
    done: (key: string, summary: string) => {
      setState((s) => ({ keys: [...s.keys, key], last: summary }));
      // The decision is saved either way; a failed reload only leaves the list as it was.
      refresh().catch(() => {});
    },
  };
}
