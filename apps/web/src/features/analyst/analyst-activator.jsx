"use client";

import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui";
import { useAnalyst, ANALYST_MODES } from "./analyst-provider";
import { useWaitingProposals } from "./use-waiting-proposals";
import { useGoalSpecs } from "@/features/goal-specs";
import { useGoals } from "@/features/goals";

/**
 * Header button that opens the analyst page.
 *
 * One name, "AI analyst", with a status suffix (it used to change name
 * between states — review-ux-flows R9):
 *   - proposals waiting        → "AI analyst · N to review"
 *   - goals without a tracker → "AI analyst · N to set up"
 *   - nothing to do            → "AI analyst"
 */
export function AnalystActivator() {
  const { requestOpen } = useAnalyst();
  const { goals } = useGoals();
  const { isClassified } = useGoalSpecs();
  const waiting = useWaitingProposals().count;

  // Only measurable goals get a tracker. Counting objectives too left this
  // saying "5 to set up" when every goal already had one.
  const measurable = (goals?.l1s || []).flatMap((l1) => l1.l2s || []);
  const remaining = measurable.filter((goal) => !isClassified(goal.id)).length;
  const allClassified = measurable.length > 0 && remaining === 0;
  const status = waiting > 0 ? ` · ${waiting} to review` : remaining > 0 ? ` · ${remaining} to set up` : "";

  return (
    <Button
      variant="tint"
      tone="lav"
      size="sm"
      onClick={() =>
        requestOpen(
          waiting > 0 ? ANALYST_MODES.REVIEW : allClassified ? ANALYST_MODES.WIDGETS : ANALYST_MODES.ANALYSIS,
        )
      }
      // No aria-label: the accessible name is the visible label (WCAG 2.5.3
      // label-in-name), so voice users can say what they see.
      aria-haspopup="dialog"
    >
      <Sparkles size={14} />
      AI analyst{status}
    </Button>
  );
}
