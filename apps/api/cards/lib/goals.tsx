/** Goal words every card shares: tiers, statuses and dates. */

import { STATUS_META, type GoalStatusKey } from "@espace-devhub/shared/goal-specs";
import { useCard } from "./card.js";
import { Badge, Choice, type Option, type Tone } from "./ui.js";

export type Tier = "not_achieved" | "achieved" | "over_achieved" | "role_model";

export const TIERS: ReadonlyArray<Option<Tier> & { tone: Tone }> = [
  { value: "not_achieved", label: "Not achieved", tone: "peach" },
  { value: "achieved", label: "Achieved", tone: "mint" },
  { value: "over_achieved", label: "Over achieved", tone: "sky" },
  { value: "role_model", label: "Role model", tone: "lav" },
];

export function TierBadge({ tier }: { tier: string | null | undefined }) {
  const t = TIERS.find((x) => x.value === tier);
  return t ? <Badge tone={t.tone}>{t.label}</Badge> : <Badge>Not graded</Badge>;
}

/** Pick one of the four tiers. `criteria` shows what each one takes for this goal. */
export function TierPicker({ value, onChange, criteria, label = "Tier", error }: {
  value: Tier | null;
  onChange: (tier: Tier) => void;
  criteria?: Partial<Record<Tier, string | null>>;
  label?: string;
  error?: string | null;
}) {
  const options = TIERS.map((t) => ({ ...t, hint: criteria?.[t.value] ?? undefined }));
  return <Choice label={label} options={options} value={value} onChange={onChange} stacked={!!criteria} error={error} />;
}

export function StatusBadge({ status }: { status: string }) {
  // Only the health view tells these apart; the shared model has no such status.
  if (status === "delegated") return <Badge>Delegated</Badge>;
  const meta = STATUS_META[status as GoalStatusKey];
  return meta ? <Badge tone={meta.tone as Tone}>{meta.label}</Badge> : <Badge>{status}</Badge>;
}

/** Formats dates in the reader's language: "3 Mar", with the year when it isn't this one. */
export function useDates() {
  const { locale, timeZone } = useCard();
  return (iso: string | null | undefined): string => {
    if (!iso) return "";
    const dayOnly = /^\d{4}-\d{2}-\d{2}$/.test(iso);
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleDateString(locale, {
      day: "numeric",
      month: "short",
      ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }),
      timeZone: dayOnly ? "UTC" : timeZone,
    });
  };
}
