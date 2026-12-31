"use client";

/**
 * /[hub]/employees/:userId/goals/:goalId — what a report delivered for one
 * goal, with the files open on the page. Same gate as their board; the server
 * checks that the person reports to you.
 */

import { Suspense } from "react";
import { useParams } from "next/navigation";
import { AppShell } from "@/components/shell/app-shell";
import { useHubSlotGuard } from "@/features/hubs";
import { ManagerDeliverables } from "@/hubs/manager";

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
  const exposed = useHubSlotGuard("employees");
  const params = useParams();
  if (!exposed) return null;
  return (
    <AppShell>
      <Suspense fallback={null}>
        <ManagerDeliverables userId={decode(String(params.userId))} goalId={decode(String(params.goalId))} />
      </Suspense>
    </AppShell>
  );
}
