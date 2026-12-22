import { AppShell } from "@/components/shell/app-shell";
import { HubSlotGate } from "@/features/hubs";
import { CompletionPlanPage } from "@/features/completion-plan";

export const dynamic = "force-dynamic";

export default function Page() {
  return (
    <HubSlotGate slot="plan">
      <AppShell>
        <CompletionPlanPage />
      </AppShell>
    </HubSlotGate>
  );
}
