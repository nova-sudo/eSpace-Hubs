"use client";

/**
 * /[hub]/goals — on the dev hub the goals map is the hub's home, so this
 * address serves its timeline and board views and forwards older links
 * (`?goal=`, `?from=checkin`). The QA hub keeps the Goals page here.
 *
 * Only hubs whose registry exposes a `goals` slot (dev, qa) render this —
 * without the gate, /manager/goals and /admin/goals served the Dev surface
 * verbatim (hub-audit §3.1).
 */

import { AppShell } from "@/components/shell/app-shell";
import { HubSlotGate } from "@/features/hubs";
import { GoalsRoute } from "@/features/goals-flow";

export const dynamic = "force-dynamic";

export default function Page() {
  return (
    <HubSlotGate slot="goals">
      <AppShell>
        <GoalsRoute />
      </AppShell>
    </HubSlotGate>
  );
}
