"use client";

/**
 * Going to another page from the shell. The bar is told where we are going, so
 * it moves at once, and the page says goodbye while the next one is on its way:
 * Home's map flies into the logo as it falls into the bar, any other page fades.
 */

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { usePathname, useRouter } from "next/navigation";
import { flushSync } from "react-dom";
import { comeBack, fadeOut, flyParts } from "@/lib/fly-out";
import { leaveThen } from "@/lib/leave-guard";

/** Nobody waits longer than this for the next page; late parts are gone with the old one. */
const LONGEST_WAIT_MS = 480;

const STAYING = { href: null };
let going = STAYING;
let timer = null;
const stopTimer = () => {
  clearTimeout(timer);
  timer = null;
};
const listeners = new Set();

function set(next) {
  going = next;
  listeners.forEach((l) => l());
}
const subscribe = (l) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** `{ href }`: the page we are leaving for, or null. */
export const useGoing = () => useSyncExternalStore(subscribe, () => going, () => STAYING);

/** Mounted once, by the shell: we have arrived (or went somewhere else instead). */
export function useArrival() {
  const pathname = usePathname();
  useEffect(() => {
    stopTimer();
    if (going !== STAYING) set(STAYING);
  }, [pathname]);
}

/** A plain click, which is ours to answer; anything else (new tab, a page's own guard) is not. */
export const isPlainClick = (e) =>
  !e.defaultPrevented && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

/** `onClick` for a `<Link>`: `leave(e, href)`. */
export function useLeavePage() {
  const router = useRouter();
  const pathname = usePathname();
  return useCallback(
    (e, href) => {
      if (!isPlainClick(e) || (href === pathname && !going.href)) return;
      e.preventDefault(); // next/link leaves a prevented click alone
      const page = document.querySelector("main") ?? document.body;
      if (going.href) {
        // Already on the way: only where to changes. Back to this page plays the farewell backwards.
        if (href === going.href) return;
        const back = href === pathname;
        const pushed = timer === null;
        if (back) stopTimer();
        set(back ? STAYING : { href });
        if (back) comeBack(page);
        if (pushed) router.push(href);
        return;
      }
      leaveThen(() => {
        router.prefetch(href);
        // Before anything flies, so the parts can follow the logo on its way.
        flushSync(() => set({ href }));
        const wait = Math.min(flyParts(page, -1) || fadeOut(page), LONGEST_WAIT_MS);
        timer = setTimeout(() => {
          timer = null;
          router.push(going.href);
        }, wait);
      });
    },
    [router, pathname],
  );
}
