"use client";

/** What the agent wants to change, in full, and the person's yes or no. */

import { Button, Card } from "@/components/ui";
import { cn } from "@/lib/cn";

export function Approval({ interrupts, small = false, onAnswer }) {
  // Under each other in a narrow note, side by side where there is room.
  const wide = small && "h-[44px] flex-1 basis-[140px]";
  const destructive = interrupts.some((i) => i.metadata.approval.destructive);
  return (
    <Card padding={small ? 12 : 24} role="group" aria-label="Confirm this change">
      <p className="text-[13px] font-semibold text-muted-fg">
        {interrupts.length > 1 ? `Make these ${interrupts.length} changes?` : "Make this change?"}
      </p>
      <div className="mt-3 flex flex-col gap-5">
        {interrupts.map(({ id, metadata: { approval } }) => (
          <section key={id}>
            <h2 className={cn("font-bold tracking-[-0.01em] [overflow-wrap:anywhere]", small ? "text-[14px]" : "text-[18px]")}>{approval.title}</h2>
            {approval.facts.length ? (
              <dl className={cn("max-h-[320px] overflow-y-auto rounded-[var(--radius-lg)] bg-card-alt", small ? "mt-2 px-3 py-0.5" : "mt-3 px-4 py-1")}>
                {approval.facts.map((f, i) => (
                  <div key={i} className={cn("grid gap-x-4 gap-y-0.5 border-t border-line py-2.5 text-[13.5px] first:border-0", !small && "sm:grid-cols-[150px_1fr]")}>
                    <dt className="text-muted-fg">{f.label}</dt>
                    <dd className="whitespace-pre-wrap font-semibold [overflow-wrap:anywhere]">{f.value}</dd>
                  </div>
                ))}
              </dl>
            ) : null}
          </section>
        ))}
      </div>
      {destructive ? <p className="mt-3 text-[13px] text-peach-text">This replaces or removes what is there now.</p> : null}
      <div className={cn("flex flex-wrap gap-2", small ? "mt-3" : "mt-5")}>
        <Button size="lg" className={cn("max-sm:h-[44px]", wide)} onClick={() => onAnswer(true)}>
          {interrupts.length > 1 ? "Yes, do all of it" : "Yes, go ahead"}
        </Button>
        <Button size="lg" variant="soft" className={cn("max-sm:h-[44px]", wide, small && "bg-[var(--note)]")} onClick={() => onAnswer(false)}>
          No, leave it
        </Button>
      </div>
    </Card>
  );
}
