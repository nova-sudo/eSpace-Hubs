"use client";

import { cn } from "@/lib/cn";
import { FOCUS } from "./mode-chips";

/** An icon button of the message box. 44px: the root font is 14px, so the scale's own step is too small for a thumb. */
export function RoundButton({ label, active = false, className, children, ...rest }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cn(
        "inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full transition-[background,opacity,scale] active:scale-95",
        FOCUS,
        "disabled:cursor-not-allowed disabled:opacity-40",
        active ? "bg-ink text-ink-on" : "bg-card-alt text-fg hover:opacity-80",
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}
