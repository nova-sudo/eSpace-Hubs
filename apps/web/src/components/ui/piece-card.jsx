import { Badge } from "./badge";
import { Card } from "./card";

/**
 * One thing the agent brought onto the page, drawn from the app's own data:
 * where it comes from, what it is, a link to the page it lives on, and the
 * thing itself.
 */
export function PieceCard({ source, tone = "neutral", title, notes, action, children }) {
  return (
    <Card padding={20} role="group" aria-label={title || source} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        {/* A basis, so a long source and the link wrap on a phone and don't overlap. */}
        <div className="min-w-0 flex-[1_1_200px]">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone={tone}>{source}</Badge>
            {notes}
          </div>
          {title ? <h2 className="mt-2.5 break-words text-[17px] font-extrabold leading-[1.3] tracking-[-0.01em]">{title}</h2> : null}
        </div>
        {action}
      </div>
      {children}
    </Card>
  );
}

/** A piece that has nothing to draw: loading, failed, or gone. */
export function PieceNote({ children, action }) {
  return (
    <div className="flex min-h-[88px] flex-wrap items-center gap-3 text-[13.5px] text-muted-fg">
      {children}
      {action}
    </div>
  );
}
