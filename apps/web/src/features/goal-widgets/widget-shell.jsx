"use client";

/**
 * Shared tile chrome for every goal widget.
 *
 * `variant` is accepted for back-compat (callers still pass "light" / "dark"
 * from the analyst overlay vs. a regular tile) but no longer switches color
 * schemes — the redesign uses one card recipe everywhere and lets the
 * `--card` / `--fg` tokens handle light/dark automatically.
 *
 * Provides:
 *   - top row (kind/cadence label + optional right-side badge)
 *   - title (spec.title, denormalized)
 *   - reasoning disclosure (collapsed by default, toggleable)
 *   - cadence stepper (auto-rendered for a ready MANUAL widget)
 *   - provenance chip (F5 data-honesty line)
 *   - footer action row
 *
 * Widgets use this purely for layout — all data-specific rendering lives in
 * the widget component itself.
 */

import { opLabel } from "@/lib/fmt";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ChevronDown } from "lucide-react";
import { Badge, Button, Label } from "@/components/ui";
import { cn } from "@/lib/cn";
import { useWidgetControls } from "./widget-controls-context";
import { SPEC_KIND_META, SPEC_VARIANTS } from "@/features/goal-specs";
import { useIsContextComplete } from "@/features/goal-context";
import { CadenceStepper } from "./cadence-stepper";
import { isGoalReady } from "./readiness";
import { ProvenanceChip, isPartial } from "./provenance-chip";
import { AssignedStatusChip } from "./assigned-status-chip";

export function WidgetShell({
  spec,
  variant: _variant = "light",
  label,
  rightChip,
  title,
  footer,
  provenance,
  // What the number counts and what it can't see: one sentence or two, kept
  // behind a disclosure so the tile leads with its number.
  about,
  // Links to the same list on the provider's own site, to check the number.
  sourceLinks,
  onRetry,
  // "Publish to GitHub…" — a COMPOSED tracker's periods as issues. Wired by
  // <GoalWidget> through the controls context; a direct prop wins when a host
  // renders the shell itself. Rendered only when something is provided.
  onPublishGithub: onPublishGithubProp,
  className = "",
  style,
  children,
}) {
  const [showReason, setShowReason] = useState(false);
  const [reanalyzing, setReanalyzing] = useState(false);
  // Set by <CadenceStepper> while a PAST window is open for backfill.
  const [editingWindow, setEditingWindow] = useState(false);
  // Optional user-controls injected by <GoalWidget>. Null handlers skip
  // rendering — widgets rendered outside the resolver (e.g. tests) still
  // work unchanged.
  const {
    onMarkDelegated,
    onEditContext,
    onReanalyze,
    onComposeOwn,
    onEditSetup,
    onEditPlan,
    onPublishGithub: onPublishGithubCtx,
    // Why the publish item is shown but disabled (e.g. GitHub not connected).
    publishGithubDisabledReason,
    // Set only for a SHARED goal — renders the "Shared by X · due …" strip.
    assigned,
    // Host already shows the title + a card (see GoalWidget `bare`).
    bare = false,
    // The host draws the cycle and opens the windows itself (the goal page).
    hideStepper = false,
  } = useWidgetControls();
  // Readiness gate for the cadence stepper. The state shells (ContextCollector
  // / Delegated / Untrackable) also render through WidgetShell, so gating the
  // stepper on widget-variant alone leaked it into the "define before tracking"
  // state. Only show the stepper once the goal is actually trackable.
  const contextComplete = useIsContextComplete(spec);

  // The footer "re-analyze" action. Prefer the injected onReanalyze
  // (GoalWidget): it re-runs the classifier and opens the analyst Review
  // pane seeded with the AI's proposal so the user vets targets/weights/
  // scope before it replaces the committed widget — with a busy state and
  // a success/failure toast. Falls back to onRetry (e.g. the analyst
  // overlay's own re-analyze) when no direct handler is wired.
  async function handleReanalyze() {
    if (reanalyzing) return;
    if (!onReanalyze) {
      onRetry?.();
      return;
    }
    setReanalyzing(true);
    try {
      await onReanalyze();
      toast.success("Re-analyzed — review & confirm the new setup.");
    } catch (err) {
      toast.error(`Re-analyze failed: ${err?.message || err}`);
    } finally {
      setReanalyzing(false);
    }
  }
  const canReanalyze = !!(onReanalyze || onRetry);
  const onPublishGithub = onPublishGithubProp ?? onPublishGithubCtx ?? null;
  const showPublishGithub = Boolean(onPublishGithub || publishGithubDisabledReason);

  return (
    <div
      className={
        bare
          ? `relative flex min-w-0 flex-col ${className}`
          : `relative flex min-h-[180px] min-w-0 flex-col overflow-hidden rounded-[var(--radius-xl)] bg-card p-5 ${className}`
      }
      style={bare ? style : { boxShadow: "var(--shadow-card)", ...style }}
    >
      {(label || rightChip) ? (
        <div className="mb-2 flex min-w-0 items-center justify-between gap-2">
          <Label className="min-w-0 truncate" title={typeof label === "string" ? label : undefined}>
            {label}
          </Label>
          {rightChip ? <span className="shrink-0">{rightChip}</span> : null}
        </div>
      ) : null}

      {assigned ? <AssignedStatusChip spec={spec} assigned={assigned} /> : null}

      {title && !bare ? (
        <div
          className="mb-1.5 text-[15px] font-bold leading-[1.3] text-fg"
          style={{
            // Long L2 titles (e.g. "Lead a weekly engineering knowledge-
            // share session") should wrap, not push the card wider.
            overflowWrap: "break-word",
            wordBreak: "normal",
            textWrap: "pretty",
          }}
          title={title}
        >
          {title}
        </div>
      ) : null}

      {/* The widget body fills the CURRENT window. While the stepper below is
          editing a past window, it is hidden rather than unmounted (so a
          half-typed current-period entry survives the detour) — the backfill
          editor replaces it instead of stacking under it. */}
      <div className={cn("flex min-h-0 flex-1 flex-col", editingWindow ? "hidden" : "")}>
        {children}
      </div>

      {/* Cadence stepper — per-window fill/status gauge for MANUAL widgets.
          Gated on the manual variant (so AUTO tiles don't mount the goal-inputs
          subscription) AND on readiness (so it never appears in the "define
          before tracking" / delegated / untrackable state shells). */}
      {spec &&
      !hideStepper &&
      SPEC_KIND_META[spec.widget]?.variant === SPEC_VARIANTS.MANUAL &&
      isGoalReady(spec, contextComplete) ? (
        <CadenceStepper spec={spec} onEditingWindowChange={setEditingWindow} />
      ) : null}

      {/* F5 data-honesty chip — what the number is made of + refresh.
          Sits ABOVE the footer controls so it reads as part of the data,
          not as another action chip. */}
      {provenance ? (
        <DataNote provenance={provenance} source={spec?.source} about={about} links={sourceLinks} />
      ) : null}

      {(spec?.reasoning || onRetry || onReanalyze || footer || onMarkDelegated || onEditContext || onComposeOwn || onEditSetup || onEditPlan || showPublishGithub) ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            {/* Primary: the two things people do most. Everything else
                (plan, definitions, delegate, build my own) lives under
                "More" — seven chips in a row was a wall. */}
            {spec?.reasoning ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setShowReason((s) => !s)}
              >
                {showReason ? "Hide why" : "Why?"}
              </Button>
            ) : null}
            {onEditSetup ? (
              <Button type="button" variant="ghost" size="sm" onClick={onEditSetup}>
                Edit setup
              </Button>
            ) : null}
            {footer}
            <MoreMenu
              items={[
                onEditPlan ? { key: "plan", label: "Edit plan", onClick: onEditPlan } : null,
                showPublishGithub
                  ? {
                      key: "github",
                      label: "Publish to GitHub…",
                      onClick: onPublishGithub || undefined,
                      disabled: !onPublishGithub,
                      title: !onPublishGithub ? publishGithubDisabledReason || undefined : undefined,
                    }
                  : null,
                onEditContext
                  ? { key: "definitions", label: "Edit definitions", onClick: onEditContext }
                  : null,
                onComposeOwn
                  ? { key: "compose", label: "Build my own tracker", onClick: onComposeOwn }
                  : null,
                onMarkDelegated
                  ? {
                      key: "delegate",
                      label: "Delegate…",
                      onClick: () => {
                        // One click used to hand the goal to "someone else"
                        // and hide the tracker with no way to know why.
                        if (
                          typeof window === "undefined" ||
                          window.confirm(
                            "Mark this goal as judged by someone else? Its tracker is hidden and you stop logging on it. You can take it back with “Self-track” later.",
                          )
                        ) {
                          onMarkDelegated();
                        }
                      },
                    }
                  : null,
              ].filter(Boolean)}
            />
          </div>
          {canReanalyze ? (
            <Button type="button" variant="soft" size="sm" onClick={handleReanalyze}>
              {reanalyzing ? "Re-analyzing…" : "Re-analyze"}
            </Button>
          ) : null}
        </div>
      ) : null}

      {showReason && spec?.reasoning ? (
        <div className="mt-2 rounded-[var(--radius-lg)] bg-card-alt p-3 text-[12.5px] leading-[1.45] text-muted-fg">
          {spec.reasoning}
        </div>
      ) : null}
    </div>
  );
}

/**
 * What the number is made of: the chip, and one disclosure for how it is
 * counted. When rows are missing the disclosure is named for that, because
 * that is what the reader will want to know.
 */
function DataNote({ provenance, source, about, links }) {
  const [open, setOpen] = useState(false);
  const partial = isPartial(provenance);
  const note = partial || !about ? sentence(provenance.note) : null;
  const text = [note, about].filter(Boolean).join(" ");
  return (
    <div className="mt-3 flex min-w-0 flex-col gap-2">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
        <ProvenanceChip provenance={provenance} source={source} />
        {text ? (
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            className="link-target inline-flex items-center gap-1 text-[12px] font-semibold text-muted-fg hover:text-fg"
          >
            {partial ? "What's missing" : "What this counts"}
            <ChevronDown size={12} aria-hidden="true" className={cn("transition-transform", open ? "rotate-180" : "")} />
          </button>
        ) : null}
        {links}
      </div>
      {open && text ? <p className="text-[12.5px] leading-[1.5] text-muted-fg">{text}</p> : null}
    </div>
  );
}

function sentence(text) {
  const t = typeof text === "string" ? text.trim() : "";
  if (!t) return null;
  return `${t.charAt(0).toUpperCase()}${t.slice(1)}${/[.!?]$/.test(t) ? "" : "."}`;
}

/**
 * A "More" disclosure holding the secondary footer actions. Plain buttons in
 * a popover — closes on outside click, Escape, or after picking an item.
 * Renders nothing when there are no items.
 */
function MoreMenu({ items }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  if (!items || items.length === 0) return null;
  return (
    <div ref={ref} className="relative">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        More
        <ChevronDown size={12} aria-hidden="true" />
      </Button>
      {open ? (
        <div
          role="menu"
          className="absolute bottom-full left-0 z-20 mb-1 flex min-w-[190px] flex-col gap-0.5 rounded-[var(--radius-lg)] bg-card p-1.5"
          style={{ boxShadow: "var(--shadow-float)" }}
        >
          {items.map((it) => (
            <button
              key={it.key}
              type="button"
              role="menuitem"
              disabled={it.disabled || undefined}
              aria-disabled={it.disabled || undefined}
              title={it.title}
              onClick={() => {
                if (it.disabled) return;
                setOpen(false);
                it.onClick?.();
              }}
              className="rounded-[var(--radius-md)] px-2.5 py-1.5 text-left text-[12.5px] font-semibold text-fg hover:bg-card-alt focus-visible:bg-card-alt focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent"
            >
              {it.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Tiny helper component: the "target X" chip that auto widgets show when
 * a source has a target. Exported so widgets can opt-in inline. `variant`
 * is accepted for back-compat and unused — the badge tone carries the
 * meaning now.
 */
export function TargetChip({ target, unit, variant: _variant = "light" }) {
  if (!target) return null;
  return (
    <Badge tone="lav">
      Target {opLabel(target.op)} {target.value}
      {unit ? ` ${unit}` : ""}
    </Badge>
  );
}
