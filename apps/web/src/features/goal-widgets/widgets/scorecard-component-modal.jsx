"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { IconButton, Label, useFocusTrap } from "@/components/ui";
import { DraftFlushProvider, useDraftRegistry } from "@/features/goal-editors";
import { GoalWidget } from "../goal-widget";
import { useConfirm } from "../use-confirm";
import { useDialogEscape } from "../escape-stack";
import {
  buildSubSpec,
  seedRubricContextIfNeeded,
} from "./scorecard-subspec";

/**
 * Modal that opens when a SCORECARD ComponentRow is clicked.
 *
 * Renders the FULL widget body — CodeRubricWidget's criteria editor +
 * Grade button + PR list with verdicts; or INCIDENT_LOG's full
 * incident logger; etc. — instead of the compact summary that lives
 * in the row.
 *
 * Synthetic-spec strategy
 * ───────────────────────
 * We can't feed the component object directly to the widget Component
 * — the standalone widgets expect a full ValidatedSpec shape with
 * `goalId`, `title`, `context`, etc. So we synthesize one from the
 * parent spec + the component:
 *
 *   goalId       = `${parentSpec.goalId}::sc${componentIndex}`
 *   title        = component.label || pretty-printed widget kind
 *   widget/kind  = component.widget/kind
 *   source       = component.source
 *   manual       = component.manual
 *   context      = synthetic "quality-standards" question for
 *                  CODE_RUBRIC so the ContextCollector route works
 *   firstReviewOnly = component.firstReviewOnly
 *
 * The synthetic `goalId` is the same id the SCORECARD widget already
 * uses for MANUAL components' `useGoalInputs` and for `useGradedPrs`'s
 * `scopeKey`, so the data the user sees in the modal IS the data the
 * scorecard scored.
 *
 * CODE_RUBRIC criteria seeding
 * ────────────────────────────
 * The standalone CodeRubricWidget reads its rubric criteria from the
 * goal-context store keyed on `spec.goalId`. The scorecard editor
 * stores criteria on `component.manual.items`. To bridge: on first
 * modal mount we seed the synthetic goalId's context with the
 * component's items. From that point on the goal-context store is
 * authoritative — edits in the rubric widget land there, and the
 * SCORECARD's aggregate (see `useRubricForSlot`) also reads from
 * context, so changes round-trip without a second persistence step.
 *
 * Backdrop click + ESC close. Body click stops propagation so the
 * widget's own buttons keep working.
 */
export function ScorecardComponentModal({
  open,
  onClose,
  parentSpec,
  parentGoal,
  component,
  index,
}) {
  const subGoalId =
    parentSpec?.goalId && Number.isFinite(index)
      ? `${parentSpec.goalId}::sc${index}`
      : null;

  // Seed criteria for CODE_RUBRIC if context is empty for this sub-id.
  // Same helper the check-in surfaces use, so the modal and the
  // check-in always seed under identical rules.
  useEffect(() => {
    if (!open) return;
    if (!subGoalId) return;
    seedRubricContextIfNeeded(subGoalId, component);
  }, [open, subGoalId, component]);

  const trapRef = useFocusTrap(open && !!component);
  const { confirm, confirmDialog } = useConfirm();
  // Guard only: the widget keeps its own Log button, but closing sees a
  // typed entry and asks first.
  const drafts = useDraftRegistry();
  const requestClose = async () => {
    if (drafts.anyDirty()) {
      const yes = await confirm({
        title: "Discard what you typed?",
        body: "This entry hasn't been saved.",
        confirmLabel: "Discard",
        cancelLabel: "Keep editing",
      });
      if (!yes) return;
      drafts.discardAll();
    }
    onClose?.();
  };
  useDialogEscape(open && !!component, requestClose);

  if (!open || !component) return null;
  if (typeof document === "undefined") return null;

  const syntheticSpec = buildSubSpec(parentSpec, component, index);
  const syntheticGoal = {
    ...(parentGoal || {}),
    id: subGoalId,
    title: syntheticSpec.title,
  };

  // Portal to document.body — escape the AppShell's transform wrapper, which
  // would otherwise be the containing block for this fixed overlay and clip it.
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${syntheticSpec.title} — full view`}
      className="fixed inset-0 z-[60] flex items-center justify-center bg-scrim px-4 py-6"
      onClick={(e) => {
        if (e.target === e.currentTarget) requestClose();
      }}
    >
      <div
        ref={trapRef}
        className="flex max-h-[88vh] w-full max-w-[680px] flex-col overflow-hidden rounded-[var(--radius-xl)] bg-card"
        onClick={(e) => e.stopPropagation()}
        style={{ boxShadow: "var(--shadow-float)" }}
      >
        <ModalHeader
          label={syntheticSpec.title}
          parentTitle={parentGoal?.title || parentSpec?.title}
          onClose={requestClose}
        />
        <div className="min-h-0 flex-1 overflow-y-auto p-6">
          {/* Route through GoalWidget rather than rendering the widget
              Component directly — GoalWidget handles the
              context-required → ContextCollector routing so a
              CODE_RUBRIC component with empty criteria walks the user
              through the same "define rubric" flow the standalone
              widget uses. State lives under the synthetic goalId so
              the SCORECARD's aggregate sees the edits immediately. */}
          <DraftFlushProvider registry={drafts} hosting={false}>
            <GoalWidget
              spec={syntheticSpec}
              goal={syntheticGoal}
              variant="dark"
              onRetry={null}
              // This widget is SYNTHETIC — its goalId is `${parent}::sc${i}`,
              // not a real goal. Re-analyze / build-your-own / edit-setup /
              // delegate would all persist a bogus top-level spec under that
              // synthetic id (and never touch the real scorecard component).
              // Suppress them here; component setup is edited via the parent
              // SCORECARD tile's "edit setup" chip. "edit truths" stays so
              // CODE_RUBRIC criteria remain editable in this modal.
              controlsOverride={{
                onReanalyze: null,
                onComposeOwn: null,
                onEditSetup: null,
                onMarkDelegated: null,
                asksFor: null,
              }}
            />
          </DraftFlushProvider>
        </div>
      </div>
      {confirmDialog}
    </div>,
    document.body,
  );
}

function ModalHeader({ label, parentTitle, onClose }) {
  return (
    <div className="flex items-center justify-between border-b border-line px-6 py-4">
      <div className="flex flex-col gap-0.5 truncate">
        {parentTitle ? (
          <Label className="truncate" title={parentTitle}>
            Scorecard · {truncate(parentTitle, 60)}
          </Label>
        ) : null}
        <span className="text-[18px] font-bold leading-none tracking-[-0.01em] text-fg">{label}</span>
      </div>
      <IconButton label="Close" onCard onClick={onClose}>
        <X size={16} />
      </IconButton>
    </div>
  );
}

function truncate(s, max) {
  if (typeof s !== "string") return "";
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}
