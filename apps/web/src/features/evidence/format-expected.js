/**
 * What was due for a period of a goal, in a few words, when its plan names
 * nothing itself. Pure.
 */
import { targetText } from "@/features/review-packet";

export function formatExpected(spec) {
  if (!spec) return null;
  if (spec.delegated?.delegated) return `Judged by ${spec.delegated.judge || "manager"}`;
  const target = targetText(spec);
  if (target) return target;
  const cadence = spec.manual?.cadence;
  if (cadence === "milestone") return "Hit listed milestones";
  if (cadence === "continuous") return "Continuous reflection";
  if (cadence === "per-incident") return "Per-incident capture";
  return cadence ? `Logged ${cadence}` : null;
}
