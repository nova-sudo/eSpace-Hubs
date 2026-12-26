"use client";

/**
 * The hubs a person can open, in one pill beside the name: at rest only the
 * one they are in, and the others slide out of it when it is pointed at,
 * reached with the keyboard or tapped. One press switches. It slides over what
 * stands beside it, so nothing moves aside. People with one hub see nothing.
 *
 * `spread` shows them all at once, for a menu (globals.css `.hub-switch`).
 */

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { useActiveHub } from "./hub-context.js";
import { useAvailableHubs } from "./use-available-hubs.js";
import { setActivePick } from "./hub-pick-store.js";
import { leaveThen } from "@/lib/leave-guard";

/** "Dev Hub" is "Dev" here: the name beside it already says Hubs. */
const shortName = (hub) => hub.label.replace(/ Hub$/, "");

export function HubSwitcher({ spread = false }) {
  const router = useRouter();
  const active = useActiveHub();
  const { hubs, status } = useAvailableHubs();
  const root = useRef(null);
  // Opened by a tap: a finger can't point at it first.
  const [tapped, setTapped] = useState(false);
  useEffect(() => {
    if (!tapped) return undefined;
    const onDown = (e) => {
      if (!root.current?.contains(e.target)) setTapped(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [tapped]);

  if (status !== "ready" || !Array.isArray(hubs) || hubs.length <= 1 || !active) return null;

  const pick = (hubId) =>
    leaveThen(() => {
      setTapped(false);
      setActivePick(hubId);
      router.push(`/${hubId}`);
    });

  return (
    <div ref={root} role="group" aria-label="Hubs" className="hub-switch" data-spread={spread} data-open={spread || tapped}>
      {/* Keeps the room of the pill at rest. */}
      <span aria-hidden="true" className="hub-room">
        {shortName(active)}
      </span>
      <div className="hub-pill">
        <button
          type="button"
          aria-current="true"
          onPointerUp={(e) => {
            if (e.pointerType !== "mouse") setTapped((v) => !v);
          }}
        >
          {shortName(active)}
        </button>
        <span className="hub-more">
          <span>
            {hubs
              .filter((h) => h.id !== active.id)
              .map((h) => (
                <button key={h.id} type="button" aria-label={`Go to ${h.label}`} onClick={() => pick(h.id)}>
                  {shortName(h)}
                </button>
              ))}
          </span>
        </span>
        <span aria-hidden="true" className="hub-hint">
          <ChevronRight size={14} />
        </span>
      </div>
    </div>
  );
}
