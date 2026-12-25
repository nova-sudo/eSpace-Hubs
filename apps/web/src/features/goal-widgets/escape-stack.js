"use client";

/**
 * Escape for dialogs that open on top of each other: only the top one gets
 * it. Each used to listen on its own, so Escape in "Edit setup" also closed
 * the fill dialog underneath. A control that used Escape itself (an open
 * select, the More menu) prevents the default, and then nothing closes.
 */

import { useEffect, useRef } from "react";

const stack = [];

function onKey(e) {
  if (e.key !== "Escape" || e.defaultPrevented) return;
  stack[stack.length - 1]?.();
}

export function useDialogEscape(active, handler) {
  const latest = useRef(handler);
  useEffect(() => {
    latest.current = handler;
  });
  useEffect(() => {
    if (!active) return undefined;
    const entry = () => latest.current?.();
    stack.push(entry);
    if (stack.length === 1) window.addEventListener("keydown", onKey);
    return () => {
      // A tick later: a dialog that closed on this very keypress must not
      // hand the same Escape to the one below it.
      setTimeout(() => {
        stack.splice(stack.indexOf(entry), 1);
        if (stack.length === 0) window.removeEventListener("keydown", onKey);
      });
    };
  }, [active]);
}
