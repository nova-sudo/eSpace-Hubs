"use client";

/**
 * A card or small view from an answer, standing on the page as a piece. Once
 * the person clicks or types in it, no later answer takes it away.
 */

import { useEffect, useRef } from "react";
import { markUsed } from "@/lib/arrangement";
import { Part } from "./turn";
import { useAgent } from "./use-agent";

export function CardPiece({ piece }) {
  const { say, busy } = useAgent();
  const root = useRef(null);
  const { key } = piece;

  // A press inside a card's frame isn't seen out here, only that the frame took the focus.
  useEffect(() => {
    const look = () => {
      const el = document.activeElement;
      if (el?.tagName === "IFRAME" && root.current?.contains(el)) markUsed(key);
    };
    window.addEventListener("blur", look);
    return () => window.removeEventListener("blur", look);
  }, [key]);

  return (
    <div ref={root} onPointerDown={() => markUsed(key)} onKeyDown={() => markUsed(key)}>
      <Part part={piece.part} latest running={busy} onSay={say} />
    </div>
  );
}
