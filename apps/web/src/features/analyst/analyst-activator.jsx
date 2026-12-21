"use client";

import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui";
import { useAnalyst, ANALYST_MODES } from "./analyst-provider";
import { useGoalSpecs } from "@/features/goal-specs";
import { useGoals } from "@/features/goals";

/**
 * Header button that opens the analyst page.
 *
 * One name, "AI analyst", with a status suffix (it used to change name
 * between states — review-ux-flows R9):
 *   - goals without a tracker → "AI analyst · N to classify"
 *   - nothing to do            → "AI analyst"
 */
export function AnalystActivator() {
  const { requestOpen } = useAnalyst();
  const { goals } = useGoals();
  const { isClassified } = useGoalSpecs();

  // Only measurable goals get a tracker. Counting objectives too left this
  // saying "5 to classify" when every goal already had one.
  const measurable = (goals?.l1s || []).flatMap((l1) => l1.l2s || []);
  const remaining = measurable.filter((goal) => !isClassified(goal.id)).length;
  const allClassified = measurable.length > 0 && remaining === 0;
  const label = remaining > 0 ? `AI analyst · ${remaining} to classify` : "AI analyst";

  return (
    <Button
      variant="tint"
      tone="lav"
      size="sm"
      onClick={() =>
        requestOpen(
          allClassified ? ANALYST_MODES.WIDGETS : ANALYST_MODES.ANALYSIS,
        )
      }
      // No aria-label: the accessible name is the visible label (WCAG 2.5.3
      // label-in-name), so voice users can say what they see.
      aria-haspopup="dialog"
    >
      <Sparkles size={14} />
      {label}
    </Button>
  );
}
