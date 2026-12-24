"use client";

/**
 * Leaving a page from the top bar: its parts fly back into the logo while the
 * next page is on its way. The logo and the bar are told where we are going,
 * so they move before the new page has arrived.
 */

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { usePathname, useRouter } from "next/navigation";
import { flyParts } from "@/lib/fly-out";
import { leaveThen } from "@/lib/leave-guard";

/** Nobody waits longer than this for a click to do something; late parts finish while the page loads. */
const LONGEST_WAIT_MS = 600;

const STAYING = { href: null, moving: false };
let going = STAYING;
let timer = null;
const listeners = new Set();

function set(next) {
  going = next;
  listeners.forEach((l) => l());
}
const subscribe = (l) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** `{ href, moving }`: the page we are leaving for, and whether we are past the farewell. */
export const useGoing = () => useSyncExternalStore(subscribe, () => going, () => STAYING);

/** Mounted once, by the shell: we have arrived (or went somewhere else instead). */
export function useArrival() {
  const pathname = usePathname();
  useEffect(() => {
    clearTimeout(timer);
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
      if (!isPlainClick(e) || href === pathname) return;
      e.preventDefault(); // next/link leaves a prevented click alone
      leaveThen(() => {
        clearTimeout(timer);
        const wait = Math.min(flyParts(document.querySelector("main") ?? document, -1), LONGEST_WAIT_MS);
        const go = () => {
          set({ href, moving: true });
          router.push(href);
        };
        if (!wait) {
          go();
          return;
        }
        set({ href, moving: false });
        router.prefetch(href);
        timer = setTimeout(go, wait);
      });
    },
    [router, pathname],
  );
}
