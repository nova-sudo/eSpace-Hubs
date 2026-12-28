"use client";

import Link from "next/link";
import { usePieceLink } from "@/components/ui";
import { goalPath } from "@/features/goal-inputs";
import { useHubLink } from "@/features/hubs";
import { cn } from "@/lib/cn";
import { FOCUS } from "./tones";

/** A goal's name, leading to its page. */
export function GoalLink({ id, className, children }) {
  const href = useHubLink()(goalPath(id));
  return (
    <Link href={href} onClick={usePieceLink(href)} className={cn("rounded-[4px] underline-offset-2 hover:underline", FOCUS, className)}>
      {children}
    </Link>
  );
}
