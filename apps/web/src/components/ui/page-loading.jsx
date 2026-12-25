"use client";

import { cn } from "@/lib/cn";
import { usePageStatus } from "./use-page-status";

/** The loading blur: three slow rainbow patches over the whole page, behind everything. */
export function Aurora() {
  return (
    <div className="aurora" aria-hidden="true">
      <i className="spark-conic" />
      <i className="spark-conic" />
      <i className="spark-conic" />
    </div>
  );
}

/** The loader: the logo's four tiles in a row, bouncing one after another. */
export function BlockLoader({ label = "Loading", className }) {
  return (
    <span role="status" aria-label={label} className={cn("block-loader", className)}>
      <i />
      <i />
      <i />
      <i />
    </span>
  );
}

/**
 * A page that is loading: the aurora over the whole page, the page's title in
 * the middle and the block loader under it. No "Loading…" words on screen;
 * `label` is what a screen reader hears. Pass `loader={false}` where the
 * logo itself is the loader (Home). While it is mounted the agent's logo spins.
 */
export function PageLoading({ title, label, loader = true }) {
  usePageStatus("loading");
  return (
    <>
      <Aurora />
      <div className="relative z-[1] flex min-h-[calc(100dvh-var(--header-height)-48px)] flex-col items-center justify-center gap-4 text-center">
        {title ? <h1 className="text-[28px] font-extrabold leading-[1.15] tracking-[-0.03em]">{title}</h1> : null}
        {loader ? <BlockLoader label={label ?? `Loading ${title ?? "the page"}`} /> : <span role="status" aria-label={label ?? "Loading"} />}
      </div>
    </>
  );
}
