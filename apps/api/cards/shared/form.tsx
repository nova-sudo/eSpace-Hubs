/**
 * Renders any FormModel (src/modules/mcp/form-model.ts) and saves it with
 * the tool its button names. Use <FormView model={…} /> for one form, or
 * <GoalForms /> to open a goal's form inside another card.
 */

import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { MAX_CARD_DOCUMENT_BYTES, buildArgs, fieldKey, trackerSaveForm, type FormAction, type FormField, type FormModel } from "../../src/modules/mcp/form-model.js";
import type { TrackerPreview } from "../../src/modules/mcp/trackers.js";
import {
  Button, CheckRow, Choice, Footer, Message, NumberField, PickList, Saved, Select, TextArea, TextField, ToolView,
  Field, askAssistant, callTool, can, tellAssistant, useAction, useCard,
} from "../lib/index.js";
import { TrackerPreviewView } from "./tracker-preview.js";

export type Result = Record<string, unknown>;
type Input = Record<string, unknown>;

/** What was saved, in words. */
export interface Summary {
  title: string;
  detail: string | null;
}

export interface FormsResult {
  heading: string;
  forms: FormModel[];
}

export interface FormViewProps {
  model: FormModel;
  /** After a save that finished the form (a preview or a period switch isn't one). */
  onSaved?: (summary: Summary) => void;
  onCancel?: () => void;
  /** Show the goal's name and subtitle. Off when a header or row already does. */
  heading?: boolean;
  /** After a period switch: the subtitle of the period now shown. */
  onSubtitle?: (subtitle: string | null) => void;
}

/** Same goal, same period, same kind: the same form, whatever it holds now. */
export const formKey = (m: FormModel) =>
  [
    m.kind,
    m.goalId,
    m.periods?.find((p) => p.selected)?.number,
    // A reading opened for a past period: a draft for one week mustn't land in another.
    m.fields.find((f) => f.path[0] === "date" && f.always)?.value as string | undefined,
  ].filter((x) => x !== undefined && x !== null).join(":");

/** What was entered, kept while a form is closed so folding a row loses nothing. */
const drafts = new Map<string, Input>();

const text = (v: unknown) => (typeof v === "string" ? v : "");

/** The saved message, and the note the assistant gets. */
function outcome(action: FormAction, model: FormModel, result: Result): Summary & { note: string } {
  const list = (v: unknown) => (Array.isArray(v) ? v.map(String).join(", ") : "");
  switch (action.tool) {
    case "record_reading": {
      const v = typeof result.value === "object" ? JSON.stringify(result.value) : String(result.value);
      return { title: "Logged", detail: null, note: `Logged ${v} on "${model.title}" (${model.goalId}).` };
    }
    case "fill_period": {
      const label = text((result.period as { label?: string } | null)?.label);
      const empty = list(result.stillEmpty);
      return {
        title: label ? `${label} saved` : "Saved",
        detail: empty ? `Still empty: ${empty}` : null,
        note: `Filled ${label || "the plan"} on "${model.title}" (${model.goalId}).${empty ? ` Still empty: ${empty}.` : ""}`,
      };
    }
    case "update_checklist": {
      const count = `${result.done} of ${result.total} done`;
      return { title: "Checklist saved", detail: count, note: `Updated the checklist on "${model.title}" (${model.goalId}): ${count}.` };
    }
    case "answer_goal_context":
      return { title: "Answers saved", detail: null, note: `Answered the setup questions on "${model.title}" (${model.goalId}).` };
    case "create_goal":
      return { title: `Added ${text(result.title)}`, detail: null, note: `Created the ${result.created} "${text(result.title)}" (${result.id}).` };
    case "update_goal":
      return { title: "Changes saved", detail: null, note: `Changed ${list(result.changed)} on "${model.subtitle}" (${model.goalId}).` };
    case "save_tracker":
      return {
        title: result.approval === "pending" ? "Sent for approval" : "Tracker saved",
        detail: result.approval === "pending" ? "You can log it once it's approved." : null,
        note: `Saved a tracker on "${model.title}" (${model.goalId}).${result.approval === "pending" ? " It waits for approval." : ""}`,
      };
    case "attach_file": {
      const to = result.period ? ` to ${text(result.period)}` : "";
      return { title: "File attached", detail: text(result.file), note: `Attached "${text(result.file)}"${to} on "${model.title}" (${model.goalId}).` };
    }
    default:
      return { title: "Saved", detail: null, note: `Saved "${model.title}".` };
  }
}

const hasQuestions = (r: Result) => Array.isArray(r.contextQuestions) && r.contextQuestions.length > 0;

interface TrackerPreviewResult {
  valid: boolean;
  preview: TrackerPreview;
  spec: Record<string, unknown>;
  notCovered?: string[];
}

export function FormView(props: FormViewProps) {
  const { model, heading = true, onSaved, onSubtitle } = props;
  const [period, setPeriod] = useState<number | null>(null);
  const [subtitle, setSubtitle] = useState(model.subtitle);
  const showSubtitle = (next: string | null) => {
    setSubtitle(next);
    onSubtitle?.(next);
  };
  const [preview, setPreview] = useState<TrackerPreviewResult | null>(null);

  if (preview && model.goalId) {
    const next = trackerSaveForm({ id: model.goalId, title: model.title }, preview.preview, preview.spec);
    return (
      <>
        <TrackerPreviewView preview={preview.preview} notCovered={preview.notCovered ?? []} />
        <Fields {...props} model={next} heading={false} onSaved={onSaved} onLeave={() => setPreview(null)} />
      </>
    );
  }
  const periods = model.periods ?? [];
  const original = periods.find((p) => p.selected)?.number;
  const selected = period ?? original ?? null;
  return (
    <>
      {heading && (model.title || subtitle) && (
        <div>
          <h2>{model.title}</h2>
          {subtitle && <p class="sub">{subtitle}</p>}
        </div>
      )}
      {periods.length > 1 && can.callTools() && (
        <Select
          label="Period"
          options={periods.map((p) => ({ value: String(p.number), label: `${p.label}${PERIOD_STATE[p.state] ?? ""}` }))}
          value={selected === null ? null : String(selected)}
          onChange={(v) => {
            const number = Number(v);
            setPeriod(number);
            // The loaded form may know the period's own title too.
            showSubtitle(number === original ? model.subtitle : (periods.find((p) => p.number === number)?.label ?? null));
          }}
        />
      )}
      {period === null || period === original ? (
        <Fields {...props} onPreview={setPreview} />
      ) : (
        <ToolView<FormsResult> tool="open_check_in" args={{ goal_id: model.goalId, period }}>
          {(data) => data.forms.filter((f) => f.kind !== "context").map((f) => (
            <LoadedPeriod key={formKey(f)} {...props} model={f} onSubtitle={showSubtitle} />
          ))}
        </ToolView>
      )}
    </>
  );
}

/** A period fetched after a switch, which brings its own subtitle. */
function LoadedPeriod(props: FormViewProps) {
  const { model, onSubtitle } = props;
  useEffect(() => {
    if (model.subtitle) onSubtitle?.(model.subtitle);
  }, [model.subtitle]);
  return <Fields {...props} />;
}

const PERIOD_STATE: Record<string, string> = { owed: " (missed)", current: " (now)", filled: " (filled)" };

/** The fields and buttons of one form, and what it turns into once saved. */
function Fields({ model, onSaved, onCancel, onPreview, onLeave }: FormViewProps & {
  onPreview?: (result: TrackerPreviewResult) => void;
  onLeave?: () => void;
}) {
  const { canWrite } = useCard();
  const id = formKey(model);
  const [input, setInput] = useState<Input>(() => drafts.get(id) ?? {});
  const [missing, setMissing] = useState<string[]>([]);
  const [nothing, setNothing] = useState(false);
  const [saved, setSaved] = useState<{ action: FormAction; result: Result } | null>(null);
  const [showMore, setShowMore] = useState(() => model.fields.some((f) => f.more && drafts.get(id)?.[fieldKey(f.path)] !== undefined));
  const pressed = useRef<FormAction | null>(null);

  const change = (f: FormField, value: unknown) => {
    // From the latest input: a file can finish loading while another field is typed in.
    setInput((now) => {
      const next = { ...now, [fieldKey(f.path)]: value };
      drafts.set(id, next);
      return next;
    });
    setNothing(false);
    setMissing((m) => m.filter((k) => k !== fieldKey(f.path)));
  };

  const send = useAction(async (action: FormAction) => {
    const { args } = buildArgs(model, action, input);
    const result = await callTool<Result>(action.tool, args);
    if (action.tool === "preview_tracker") {
      onPreview?.(result as unknown as TrackerPreviewResult);
      return;
    }
    drafts.delete(id);
    setSaved({ action, result });
    const out = outcome(action, model, result);
    void tellAssistant(out.note);
    // A tracker with setup questions is finished once they are answered.
    if (!hasQuestions(result)) onSaved?.({ title: out.title, detail: out.detail });
  });

  const press = (action: FormAction) => {
    if (action.tool === "open_tracker_setup" && onLeave) return onLeave();
    const need = buildArgs(model, action, input).missing;
    if (!showMore && model.fields.some((f) => f.more && need.includes(fieldKey(f.path)))) {
      // The field wasn't on screen yet, so show it before calling it missing.
      setShowMore(true);
      return;
    }
    setMissing(need);
    if (need.length > 0) return;
    if (action.tool === "fill_period" && Object.keys(input).length === 0) {
      setNothing(true);
      return;
    }
    pressed.current = action;
    void send.run(action);
  };

  if (saved) {
    const out = outcome(saved.action, model, saved.result);
    return (
      <>
        <Saved title={out.title}>{out.detail}</Saved>
        {hasQuestions(saved.result) && model.goalId && <GoalForms goalId={model.goalId} only="context" onSaved={onSaved} />}
      </>
    );
  }

  const writable = canWrite && can.callTools();
  const main = model.fields.filter((f) => !f.more);
  const more = model.fields.filter((f) => f.more);
  const field = (f: FormField) => {
    const k = fieldKey(f.path);
    return (
      <FieldControl key={k} field={f} about={model.title} value={k in input ? input[k] : undefined}
        error={missing.includes(k) ? "Fill this in first." : null} onChange={(v) => change(f, v)} />
    );
  };
  // Plain buttons, not a <form>: a chat's sandbox may block form submission,
  // and then a submit button silently does nothing.
  return (
    <div class="form">
      {model.message && (model.kind === "notice" ? <Message>{model.message}</Message> : <p>{model.message}</p>)}
      {main.map(field)}
      {showMore && more.map(field)}
      {more.length > 0 && !showMore && model.kind !== "tracker" && (
        <button type="button" class="more" onClick={() => setShowMore(true)}>
          {model.actions[0]?.tool === "fill_period" ? "Add evidence" : "More options"}
        </button>
      )}
      {model.actions.length > 0 && !writable && <Message>Tell the assistant what to save here.</Message>}
      {writable && (model.actions.length > 0 || onCancel) && (
        <Footer>
          {model.actions.map((a) => (
            <Button key={a.label} kind={a.style}
              busy={send.busy && pressed.current === a} disabled={send.busy}
              onClick={() => press(a)}>
              {a.label}
            </Button>
          ))}
          {onCancel && <Button kind="secondary" disabled={send.busy} onClick={onCancel}>Cancel</Button>}
        </Footer>
      )}
      {nothing && <Message>Change something first, then save.</Message>}
      {send.error && <Message tone="peach">{send.error}</Message>}
    </div>
  );
}

// ─── fields ──────────────────────────────────────────────────────────

interface ControlProps {
  field: FormField;
  /** The goal's title, for messages to the assistant. */
  about: string;
  /** Undefined until the user changes it. */
  value: unknown;
  error: string | null;
  onChange: (value: unknown) => void;
}

const num = (v: unknown) => (typeof v === "number" ? v : null);
const list = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);

function FieldControl({ field: f, about, value: entered, error, onChange }: ControlProps) {
  const value = entered === undefined ? f.value : entered;
  const base = { label: f.label, hint: f.help, error };
  if (f.readOnly) {
    return (
      <div class="field">
        <span class="hint">{f.label}, filled automatically</span>
        <strong>{value === null || value === undefined || value === "" ? "Nothing yet" : `${String(value)}${f.unit ? ` ${f.unit}` : ""}`}</strong>
      </div>
    );
  }
  switch (f.control) {
    case "toggle":
      return <CheckRow label={f.label} hint={f.help} checked={value === true} onChange={onChange} />;
    case "number":
      return <NumberField {...base} value={num(value)} onChange={onChange} unit={f.unit} min={f.min} max={f.max} step={f.step} />;
    case "date":
      return <TextField {...base} type="date" value={text(value)} onChange={onChange} />;
    case "link":
      return <TextField {...base} type="url" placeholder="https://" value={text(value)} onChange={onChange} />;
    case "textarea":
      return <TextArea {...base} value={text(value)} onChange={onChange} maxLength={f.maxLength} />;
    case "choice":
      return (
        <Clearable field={f} value={value} onChange={onChange}>
          <Choice {...base} options={f.options ?? []} value={(value ?? null) as string | number | null} onChange={onChange} />
        </Clearable>
      );
    case "select": {
      // The device's picker only knows text; hand back the option's own value.
      const options = f.options ?? [];
      const i = options.findIndex((o) => o.value === value);
      return (
        <Clearable field={f} value={value} onChange={onChange}>
          <Select {...base} options={options.map((o, n) => ({ value: String(n), label: o.label }))} value={i < 0 ? null : String(i)}
            onChange={(n) => onChange(options[Number(n)]!.value)} />
        </Clearable>
      );
    }
    case "checklist": {
      const options = f.options ?? [];
      const on = new Set(entered === undefined ? options.filter((o) => o.checked).map((o) => o.value) : (entered as unknown[]));
      if (options.length === 0) return null;
      return (
        <fieldset class="field">
          <legend>{f.label}</legend>
          {options.map((o) => (
            <CheckRow key={o.value} label={o.label} checked={on.has(o.value)}
              onChange={(tick) => onChange(options.map((x) => x.value).filter((v) => (v === o.value ? tick : on.has(v))))} />
          ))}
        </fieldset>
      );
    }
    case "multi":
      return <Multi field={f} value={list(value)} error={error} onChange={onChange} />;
    case "lines":
      return <Lines field={f} value={list(value)} error={error} onChange={onChange} />;
    case "document":
      return <DocumentField field={f} about={about} value={text(value)} error={error} onChange={onChange} />;
    case "file":
      return <FileField field={f} value={value as PickedFile | null} error={error} onChange={onChange} />;
    default:
      return <TextField {...base} value={text(value)} onChange={onChange} maxLength={f.maxLength} />;
  }
}

/** Radios and pickers can't be emptied by themselves. */
function Clearable({ field, value, onChange, children }: Pick<ControlProps, "field" | "value" | "onChange"> & { children: ComponentChildren }) {
  const empty = value === null || value === undefined || value === "" || (field.options ?? []).some((o) => o.value === "");
  return (
    <div class="field">
      {children}
      {!field.required && !empty && (
        <button type="button" class="more" aria-label={`Clear ${field.label}`} onClick={() => onChange(null)}>Clear</button>
      )}
    </div>
  );
}

const splitLines = (s: string) => s.split("\n").map((x) => x.trim()).filter(Boolean);

/** One entry per line. The raw text stays local, so a new line isn't trimmed away while typing. */
function Lines({ field: f, value, error, onChange }: Omit<ControlProps, "value" | "about"> & { value: string[] }) {
  const [raw, setRaw] = useState(value.join("\n"));
  return (
    <TextArea label={f.label} hint={f.help ?? "One per line."} error={error} value={raw}
      onChange={(v) => { setRaw(v); onChange(splitLines(v)); }} />
  );
}

/** The file as base64, without the data: prefix. */
const base64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(new Error("Couldn't open that file. Try again."));
    reader.readAsDataURL(file);
  });

interface ReadDocument {
  filename: string;
  text: string;
  warnings: string[];
}

/** Pick a file; the server reads it and the form sends its text. Nothing is stored. */
function DocumentField({ field: f, about, value, error, onChange }: Omit<ControlProps, "value"> & { value: string }) {
  const [doc, setDoc] = useState<ReadDocument | null>(null);
  const input = useRef<HTMLInputElement | null>(null);
  const read = useAction(async (file: File) => {
    setDoc(null);
    onChange("");
    if (file.size > MAX_CARD_DOCUMENT_BYTES) {
      throw new Error(`That file is over ${MAX_CARD_DOCUMENT_BYTES / 1024 / 1024} MB. Attach it in the chat instead.`);
    }
    const result = await callTool<ReadDocument>("read_plan_document", { filename: file.name, content_base64: await base64(file) });
    setDoc(result);
    onChange(result.text);
  });
  const ask = useAction(() =>
    askAssistant(`I want to attach the plan document for my goal "${about}" here in the chat. Ask me for the file, read all of it, and build the tracker from its text with preview_tracker (mode "describe"). Show me the preview before saving.`));
  const added = value !== "";
  return (
    <Field label={f.label} hint={f.help ?? "PDF, Word, Excel or CSV, up to 4 MB."} error={read.error ?? error}>
      {(p) => (
        <>
          <input {...p} ref={input} type="file" class="sr-only" tabIndex={-1} accept=".pdf,.docx,.xlsx,.xls,.csv"
            onChange={(e) => {
              const el = e.currentTarget as HTMLInputElement;
              const file = el.files?.[0];
              // Cleared so picking the same file again counts as a change.
              el.value = "";
              if (file) void read.run(file);
            }} />
          <div class="file">
            {added && <strong class="grow">{doc?.filename ?? "Document added"}</strong>}
            <Button kind="secondary" busy={read.busy} onClick={() => input.current?.click()}>
              {added ? "Change file" : "Choose file"}
            </Button>
          </div>
          {added && doc && doc.warnings.length > 0 && <Message tone="lemon">{doc.warnings.join(" ")}</Message>}
          {!added && can.sendMessage() && (
            <button type="button" class="more" disabled={ask.busy || ask.done} onClick={() => void ask.run()}>
              {ask.done ? "Asked in the chat" : "Attach it in the chat instead"}
            </button>
          )}
        </>
      )}
    </Field>
  );
}

interface PickedFile {
  filename: string;
  content_base64: string;
}

/** Pick a file to keep. The form sends the file itself, and the server decides whether it may be kept. */
function FileField({ field: f, value, error, onChange }: Omit<ControlProps, "value" | "about"> & { value: PickedFile | null }) {
  const input = useRef<HTMLInputElement | null>(null);
  const read = useAction(async (file: File) => {
    onChange(null);
    if (file.size === 0) throw new Error("That file is empty.");
    if (file.size > MAX_CARD_DOCUMENT_BYTES) {
      throw new Error(`That file is over ${MAX_CARD_DOCUMENT_BYTES / 1024 / 1024} MB. Attach it on the goal's own page instead.`);
    }
    onChange({ filename: file.name, content_base64: await base64(file) });
  });
  return (
    <Field label={f.label} hint={f.help ?? "A document, sheet, image or zip, up to 4 MB."} error={read.error ?? error}>
      {(p) => (
        <>
          <input {...p} ref={input} type="file" class="sr-only" tabIndex={-1}
            accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.txt,.md,.html,.htm,.json,.png,.jpg,.jpeg,.gif,.webp,.svg,.zip"
            onChange={(e) => {
              const el = e.currentTarget as HTMLInputElement;
              const file = el.files?.[0];
              // Cleared so picking the same file again counts as a change.
              el.value = "";
              if (file) void read.run(file);
            }} />
          <div class="file">
            {value && <strong class="grow">{value.filename}</strong>}
            <Button kind="secondary" busy={read.busy} onClick={() => input.current?.click()}>
              {value ? "Change file" : "Choose file"}
            </Button>
          </div>
        </>
      )}
    </Field>
  );
}

function Multi({ field: f, value, error, onChange }: Omit<ControlProps, "value" | "about"> & { value: string[] }) {
  const known = (f.options ?? []).map((o) => String(o.value));
  const picked = value.filter((v) => known.includes(v));
  const [raw, setRaw] = useState(value.filter((v) => !known.includes(v)).join("\n"));
  const emit = (ids: string[], extra: string) => onChange([...new Set([...ids, ...splitLines(extra)])]);
  return (
    <>
      {known.length > 0 && (
        <PickList label={f.label} items={(f.options ?? []).map((o) => ({ id: String(o.value), label: o.label }))}
          selected={picked} onChange={(ids) => emit(ids, raw)} />
      )}
      {f.allowOther && (
        <TextArea label={known.length > 0 ? "Not in the list" : f.label} hint="One per line." rows={2} value={raw}
          onChange={(v) => { setRaw(v); emit(picked, v); }} />
      )}
      {error && <span class="field-error" role="alert">{error}</span>}
    </>
  );
}

// ─── a goal's forms inside another card ──────────────────────────────

/** One goal's log form (with its setup questions, if any) or tracker setup, fetched and shown in place. */
export function GoalForms({ goalId, tool = "open_check_in", period, date, only, heading = false, onSaved }: {
  goalId: string;
  tool?: "open_check_in" | "open_tracker_setup";
  /** open_check_in: the plan period, or the day a reading is for. */
  period?: string;
  date?: string;
  only?: "context";
  heading?: boolean;
  onSaved?: (summary: Summary) => void;
}) {
  return (
    <ToolView<FormsResult> tool={tool} args={{ goal_id: goalId, ...(period ? { period } : {}), ...(date ? { date } : {}) }}>
      {(data) => data.forms
        .filter((f) => !only || f.kind === only)
        .map((f) => <FormView key={formKey(f)} model={f} heading={heading} onSaved={onSaved} />)}
    </ToolView>
  );
}
