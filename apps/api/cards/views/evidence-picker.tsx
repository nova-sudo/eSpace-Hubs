/** open_evidence_picker: star merged pull requests, each with an optional note. */

import { Card, Header, mountCard, type CardProps } from "../lib/index.js";
import { EvidencePicker, alreadyStarred, type PickerData } from "../shared/evidence-picker.js";

function EvidencePickerCard({ data }: CardProps<PickerData>) {
  const already = alreadyStarred(data);
  return (
    <Card>
      <Header title={data.heading} sub={`Pull requests you merged in the last ${data.days} days${already > 0 ? `, ${already} already starred` : ""}`} />
      <EvidencePicker data={data} />
    </Card>
  );
}

mountCard<PickerData>(EvidencePickerCard, { tool: "open_evidence_picker" });
