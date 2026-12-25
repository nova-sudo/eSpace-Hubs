"use client";

import { useMemo } from "react";
import { Card } from "@/components/ui";
import { readPayload } from "./packet-format";
import { PacketLegacy } from "./packet-legacy";
import { selectTemplate } from "./packet-model";
import { Deck } from "./templates/deck";
import { Dossier } from "./templates/dossier";
import { Journey } from "./templates/journey";
import { Scorecard } from "./templates/scorecard";

export { selectTemplate };

const TEMPLATES = { scorecard: Scorecard, journey: Journey, deck: Deck, dossier: Dossier };

/** Renders a packet in whichever template it was frozen with. */
export function PacketView({ packet, mode = "page" }) {
  const kind = selectTemplate(packet);
  const payload = useMemo(() => readPayload(packet?.payload), [packet?.payload]);
  if (kind === "legacy") return <PacketLegacy packet={packet} />;
  const Template = TEMPLATES[kind];
  if (!Template || !payload) {
    return (
      <Card className="p-5">
        <p className="text-[13px] text-muted-fg">Unknown template. This packet can't be shown in this version of the app.</p>
      </Card>
    );
  }
  // The preview sits in a 300px sidebar on a wide screen, so the templates
  // size themselves to this box, not to the window.
  return (
    <div className="@container">
      <Template payload={payload} mode={mode} submittedAt={packet.submittedAt} />
    </div>
  );
}
