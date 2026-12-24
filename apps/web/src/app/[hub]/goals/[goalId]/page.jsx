"use client";

/** /[hub]/goals/<goalId> — one goal on the whole page. Same gate as /goals. */

import { useParams } from "next/navigation";
import { AppShell } from "@/components/shell/app-shell";
import { HubSlotGate } from "@/features/hubs";
import { GoalPage } from "@/features/goals-flow";

export const dynamic = "force-dynamic";

/** Next hands the segment over still encoded; a stray "%" is not an error page. */
function decode(segment) {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

export default function Page() {
  const { goalId } = useParams();
  return (
    <HubSlotGate slot="goals">
      <AppShell>
        <GoalPage goalId={decode(String(goalId))} />
      </AppShell>
    </HubSlotGate>
  );
}
