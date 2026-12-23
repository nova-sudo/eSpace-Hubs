/**
 * Shared card parts. Surfaces, text and borders follow the chat app's own
 * colors; the design system's five tints carry state (docs/design-system-v2.md).
 * No menus or popovers: the chat clips them. Prefer visible choices.
 */

import type { ComponentChildren } from "preact";
import { useId, useState } from "preact/hooks";
import type { Action } from "./card.js";

export type Tone = "neutral" | "mint" | "sky" | "lav" | "peach" | "lemon";

const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(" ");

// ─── layout ──────────────────────────────────────────────────────────

export function Card({ children }: { children: ComponentChildren }) {
  return <main class="card">{children}</main>;
}

/** `onBack` adds a Back button, for a view opened inside the card. */
export function Header({ title, sub, right, onBack }: {
  title: string;
  sub?: ComponentChildren;
  right?: ComponentChildren;
  onBack?: () => void;
}) {
  return (
    <header class="header">
      {onBack && (
        <button type="button" class="back" aria-label="Back" onClick={onBack}>
          <Chevron turn="left" />
        </button>
      )}
      <div class="grow">
        <h1>{title}</h1>
        {sub && <p class="sub">{sub}</p>}
      </div>
      {right}
    </header>
  );
}

export function Section({ title, right, children }: { title?: string; right?: ComponentChildren; children: ComponentChildren }) {
  return (
    <section class="section">
      {(title || right) && (
        <div class="section-head">
          <h2 class="grow">{title}</h2>
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

/** Bottom of the card: at most one primary and one secondary button. */
export function Footer({ children }: { children: ComponentChildren }) {
  return <footer class="footer">{children}</footer>;
}

export interface RowProps {
  title: ComponentChildren;
  sub?: ComponentChildren;
  badge?: ComponentChildren;
  right?: ComponentChildren;
  /** The start of what `detail` holds, shown while it is closed. */
  preview?: ComponentChildren;
  /** Content that opens in place under the row. */
  detail?: ComponentChildren;
  /** Go to another view in the card. Not with `detail`. */
  onOpen?: () => void;
  defaultOpen?: boolean;
}

export function Row({ title, sub, badge, right, preview, detail, onOpen, defaultOpen = false }: RowProps) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  const text = (
    <span class="grow">
      <span class="row-title">{title}</span>
      {sub && <span class="row-sub">{sub}</span>}
    </span>
  );
  if (onOpen) {
    return (
      <li class="row">
        <div class="row-line">
          <button type="button" class="row-toggle" onClick={onOpen}>
            {text}
            {badge}
            <Chevron turn="right" />
          </button>
          {right}
        </div>
      </li>
    );
  }
  if (!detail) {
    return (
      <li class="row">
        <div class="row-line">
          {text}
          {badge}
          {right}
        </div>
      </li>
    );
  }
  return (
    <li class="row">
      <div class="row-line">
        <button type="button" class="row-toggle" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
          {text}
          {badge}
          <Chevron turn={open ? "up" : "down"} />
          {preview && !open && <span class="row-preview">{preview}</span>}
        </button>
        {right}
      </div>
      {open && (
        <div class="row-detail" id={id}>
          {detail}
        </div>
      )}
    </li>
  );
}

/** Rows with the first few shown; the rest open with one button. */
export function Rows<T>({ items, initial = 5, render, empty }: {
  items: readonly T[];
  initial?: number;
  render: (item: T, index: number) => ComponentChildren;
  empty?: string;
}) {
  const [all, setAll] = useState(false);
  if (items.length === 0) return empty ? <p class="empty">{empty}</p> : null;
  // One hidden row isn't worth a button.
  const shown = all || items.length <= initial + 1 ? items : items.slice(0, initial);
  const hidden = items.length - shown.length;
  return (
    <>
      <ul class="rows">{shown.map(render)}</ul>
      {hidden > 0 && (
        <button type="button" class="more" onClick={() => setAll(true)}>
          Show {hidden} more
        </button>
      )}
    </>
  );
}

// ─── display ─────────────────────────────────────────────────────────

export function Badge({ tone = "neutral", children }: { tone?: Tone; children: ComponentChildren }) {
  return <span class={cx("badge", `t-${tone}`)}>{children}</span>;
}

export function Message({ tone = "neutral", children }: { tone?: Tone; children: ComponentChildren }) {
  return (
    <p class={cx("message", `t-${tone}`)} role={tone === "peach" ? "alert" : "status"}>
      {children}
    </p>
  );
}

/** `figures` keeps exactly three on one line. */
export function Stats({ children, figures }: { children: ComponentChildren; figures?: boolean }) {
  return <dl class={cx("stats", figures && "figures")}>{children}</dl>;
}

export function Stat({ label, value, note }: { label: string; value: ComponentChildren; note?: ComponentChildren }) {
  return (
    <div class="stat">
      <dt>{label}</dt>
      <dd>{value}</dd>
      {note && <dd class="stat-note">{note}</dd>}
    </div>
  );
}

/** A filled bar. `label` is read out, so say what it measures. */
export function Meter({ value, max, label }: { value: number; max: number; label: string }) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  return (
    <div class="meter" role="meter" aria-label={label} aria-valuenow={value} aria-valuemin={0} aria-valuemax={max}>
      <span style={{ width: `${pct}%` }} />
    </div>
  );
}

/** A small trend line. Null points leave a gap. `label` is read out: say what moved, from what to what. */
export function Sparkline({ values, label }: { values: ReadonlyArray<number | null>; label: string }) {
  const known = values.filter((v): v is number => v !== null);
  // Weeks with gaps on both sides would only be loose dots, not a line.
  if (!values.some((v, i) => v !== null && i > 0 && values[i - 1] !== null)) return null;
  const min = Math.min(...known);
  const span = Math.max(...known) - min;
  const x = (i: number) => 3 + (i / (values.length - 1)) * 90;
  const y = (v: number) => (span === 0 ? 14 : 25 - ((v - min) / span) * 22);
  let pen = "M";
  let path = "";
  let last: [number, number] | null = null;
  values.forEach((v, i) => {
    if (v === null) {
      pen = "M";
      return;
    }
    path += `${pen}${x(i).toFixed(1)} ${y(v).toFixed(1)}`;
    pen = "L";
    last = [x(i), y(v)];
  });
  return (
    <svg class="spark" viewBox="0 0 96 28" role="img" aria-label={label}>
      <path d={path} />
      {last && <circle cx={last[0]} cy={last[1]} r="2.5" />}
    </svg>
  );
}

export function Skeleton() {
  return (
    <div class="skeleton" role="status" aria-label="Loading">
      <span style={{ width: "42%" }} />
      <span />
      <span />
      <span style={{ width: "70%" }} />
    </div>
  );
}

/** What a form or an item turns into once it is saved. */
export function Saved({ title, children }: { title: string; children?: ComponentChildren }) {
  return (
    <div class="saved" role="status">
      <Check />
      <div class="grow">
        <strong>{title}</strong>
        {children && <div class="row-sub">{children}</div>}
      </div>
    </div>
  );
}

const Check = () => (
  <svg class="icon" viewBox="0 0 20 20" aria-hidden="true">
    <path d="M4.5 10.5l3.5 3.5 7.5-8" />
  </svg>
);

export const Chevron = ({ turn }: { turn: "up" | "down" | "left" | "right" }) => (
  <svg class={cx("icon chevron", turn)} viewBox="0 0 20 20" aria-hidden="true">
    <path d="M6 8l4 4 4-4" />
  </svg>
);

// ─── buttons ─────────────────────────────────────────────────────────

export interface ButtonProps {
  children: ComponentChildren;
  onClick?: () => void;
  kind?: "primary" | "secondary" | "danger";
  size?: "md" | "sm";
  busy?: boolean;
  done?: boolean;
  disabled?: boolean;
  type?: "button" | "submit";
  /** Read out instead of the visible text, e.g. "Mark Ship the API seen". */
  label?: string;
}

export function Button({ children, onClick, kind = "primary", size = "md", busy, done, disabled, type = "button", label }: ButtonProps) {
  return (
    <button
      type={type}
      class={cx("btn", kind, size === "sm" && "sm")}
      disabled={disabled || busy || done}
      aria-busy={busy || undefined}
      aria-label={label}
      onClick={onClick}
    >
      {busy ? <span class="spin" aria-hidden="true" /> : done ? <Check /> : null}
      {children}
    </button>
  );
}

/** A button wired to useAction(), with its error underneath. */
export function ActionButton({ action, doneLabel, children, ...rest }: Omit<ButtonProps, "busy" | "done" | "onClick" | "type"> & {
  action: Action<[]>;
  doneLabel?: string;
}) {
  return (
    <span class="action">
      <Button {...rest} busy={action.busy} done={action.done} onClick={() => void action.run()}>
        {action.done && doneLabel ? doneLabel : children}
      </Button>
      {action.error && <span class="field-error" role="alert">{action.error}</span>}
    </span>
  );
}

/** A final action that asks once, in place. */
export function ConfirmButton({ action, question, confirmLabel, children, kind = "primary", disabled }: {
  action: Action<[]>;
  question: string;
  confirmLabel: string;
  children: ComponentChildren;
  kind?: ButtonProps["kind"];
  disabled?: boolean;
}) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <Button kind={kind} disabled={disabled} done={action.done} onClick={() => setAsking(true)}>
        {children}
      </Button>
    );
  }
  return (
    <div class="confirm" role="group" aria-label={question}>
      <span class="grow">{question}</span>
      <Button
        kind={kind}
        busy={action.busy}
        onClick={() => void action.run().then((ok) => ok && setAsking(false))}
      >
        {confirmLabel}
      </Button>
      <Button kind="secondary" disabled={action.busy} onClick={() => { action.reset(); setAsking(false); }}>
        Cancel
      </Button>
      {action.error && <span class="field-error" role="alert">{action.error}</span>}
    </div>
  );
}

// ─── form controls ───────────────────────────────────────────────────

export interface FieldProps {
  label: string;
  hint?: string;
  error?: string | null;
}

/** Label, hint and error around one control; the control gets the id and aria props. */
export function Field({ label, hint, error, children }: FieldProps & {
  children: (props: { id: string; "aria-describedby"?: string; "aria-invalid"?: boolean }) => ComponentChildren;
}) {
  const id = useId();
  const note = error || hint;
  return (
    <div class="field">
      <label for={id}>{label}</label>
      {children({ id, "aria-describedby": note ? `${id}-note` : undefined, "aria-invalid": error ? true : undefined })}
      {note && (
        <span id={`${id}-note`} class={error ? "field-error" : "hint"} role={error ? "alert" : undefined}>
          {note}
        </span>
      )}
    </div>
  );
}

type TextProps = FieldProps & {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  maxLength?: number;
};

const read = (e: Event) => (e.currentTarget as HTMLInputElement).value;

export function TextField({ value, onChange, placeholder, maxLength, type = "text", min, max, ...field }: TextProps & {
  type?: "text" | "date" | "url";
  min?: string;
  max?: string;
}) {
  return (
    <Field {...field}>
      {(p) => (
        <input {...p} class="input" type={type} value={value} min={min} max={max} placeholder={placeholder}
          maxLength={maxLength} onInput={(e) => onChange(read(e))} />
      )}
    </Field>
  );
}

export function TextArea({ value, onChange, placeholder, maxLength, rows = 3, ...field }: TextProps & { rows?: number }) {
  return (
    <Field {...field}>
      {(p) => (
        <textarea {...p} class="input" rows={rows} value={value} placeholder={placeholder} maxLength={maxLength}
          onInput={(e) => onChange((e.currentTarget as HTMLTextAreaElement).value)} />
      )}
    </Field>
  );
}

/** A number with minus and plus. Null while empty. */
export function NumberField({ value, onChange, step = 1, min, max, unit, ...field }: FieldProps & {
  value: number | null;
  onChange: (value: number | null) => void;
  step?: number;
  min?: number;
  max?: number;
  unit?: string;
}) {
  const clamp = (n: number) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, n));
  const nudge = (by: number) => onChange(clamp(Math.round(((value ?? 0) + by) * 1e6) / 1e6));
  return (
    <Field {...field}>
      {(p) => (
        <span class="stepper">
          <button type="button" class="step" aria-label={`Less ${field.label}`} disabled={min !== undefined && (value ?? 0) <= min}
            onClick={() => nudge(-step)}>−</button>
          <input {...p} class="input" type="number" inputMode="decimal" step="any" min={min} max={max}
            value={value ?? ""} onInput={(e) => { const v = read(e); onChange(v === "" ? null : Number(v)); }} />
          <button type="button" class="step" aria-label={`More ${field.label}`} disabled={max !== undefined && (value ?? 0) >= max}
            onClick={() => nudge(step)}>+</button>
          {unit && <span class="hint">{unit}</span>}
        </span>
      )}
    </Field>
  );
}

export interface Option<V extends string | number> {
  value: V;
  label: string;
  hint?: string;
  tone?: Tone;
}

/** Longer labels than this wrap on a phone, and a pill can't hold two lines. */
const PILL_LABEL = 28;

/**
 * One of a few, all visible: 1-5 scores, P1-P4, tiers. `stacked` gives each
 * option its own line with its hint. Long labels become a list of rows.
 */
export function Choice<V extends string | number>({ label, options, value, onChange, stacked, error, hideLabel }: {
  label: string;
  options: ReadonlyArray<Option<V>>;
  value: V | null;
  onChange: (value: V) => void;
  stacked?: boolean;
  error?: string | null;
  hideLabel?: boolean;
}) {
  const name = useId();
  const long = !stacked && options.some((o) => o.label.length > PILL_LABEL);
  return (
    <fieldset class="field">
      <legend class={hideLabel ? "sr-only" : undefined}>{label}</legend>
      <div class={cx("choice", stacked && "stacked", long && "list")}>
        {options.map((o) => (
          <label key={o.value} class={cx("option", o.tone && `t-${o.tone}`)}>
            <input type="radio" name={name} checked={value === o.value} onChange={() => onChange(o.value)} />
            <span>{o.label}</span>
            {o.hint && <span class="hint">{o.hint}</span>}
          </label>
        ))}
      </div>
      {error && <span class="field-error" role="alert">{error}</span>}
    </fieldset>
  );
}

/** Filter chips over a list. Options with a count of 0 are left out. */
export function Filters<V extends string>({ label, options, value, onChange }: {
  label: string;
  options: ReadonlyArray<{ value: V; label: string; count: number }>;
  value: V;
  onChange: (value: V) => void;
}) {
  return (
    <div class="filters" role="group" aria-label={label}>
      {options.filter((o) => o.count > 0 || o.value === value).map((o) => (
        <button key={o.value} type="button" class="filter" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label} <span>{o.count}</span>
        </button>
      ))}
    </div>
  );
}

/** For lists too long for Choice. Uses the device's own picker, which the chat can't clip. */
export function Select<V extends string>({ options, value, onChange, placeholder, ...field }: FieldProps & {
  options: ReadonlyArray<Option<V>>;
  value: V | null;
  onChange: (value: V) => void;
  placeholder?: string;
}) {
  return (
    <Field {...field}>
      {(p) => (
        <select {...p} class="input" value={value ?? ""} onChange={(e) => onChange((e.currentTarget as HTMLSelectElement).value as V)}>
          {value === null && <option value="" disabled>{placeholder ?? "Choose one"}</option>}
          {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      )}
    </Field>
  );
}

export function CheckRow({ label, hint, checked, onChange, disabled }: {
  label: ComponentChildren;
  hint?: ComponentChildren;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label class="check">
      <input type="checkbox" checked={checked} disabled={disabled}
        onChange={(e) => onChange((e.currentTarget as HTMLInputElement).checked)} />
      <span class="grow">
        <span class="row-title">{label}</span>
        {hint && <span class="row-sub">{hint}</span>}
      </span>
    </label>
  );
}

/** Pick any number of rows, with a search box once the list is long. */
export function PickList({ label, items, selected, onChange, initial = 6 }: {
  label: string;
  items: ReadonlyArray<{ id: string; label: string; hint?: string }>;
  selected: readonly string[];
  onChange: (ids: string[]) => void;
  initial?: number;
}) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const hits = q ? items.filter((i) => `${i.label} ${i.hint ?? ""}`.toLowerCase().includes(q)) : items;
  const allPicked = hits.length > 0 && hits.every((i) => selected.includes(i.id));
  const toggleAll = () => {
    const ids = new Set(hits.map((i) => i.id));
    onChange(allPicked ? selected.filter((id) => !ids.has(id)) : [...new Set([...selected, ...ids])]);
  };
  return (
    <fieldset class="field">
      <legend>{label}</legend>
      <div class="section-head">
        <span class="hint grow">{selected.length} of {items.length} picked</span>
        <button type="button" class="more" onClick={toggleAll}>{allPicked ? "Clear" : "Pick all"}</button>
      </div>
      {items.length > initial && (
        <input class="input" type="search" placeholder="Search" aria-label={`Search ${label}`} value={query}
          onInput={(e) => setQuery(read(e))} />
      )}
      <Rows key={q} items={hits} initial={initial} empty="Nothing matches." render={(i) => (
        <li class="row" key={i.id}>
          <CheckRow label={i.label} hint={i.hint} checked={selected.includes(i.id)}
            onChange={(on) => onChange(on ? [...selected, i.id] : selected.filter((id) => id !== i.id))} />
        </li>
      )} />
    </fieldset>
  );
}
