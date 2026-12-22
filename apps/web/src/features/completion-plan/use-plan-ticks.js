"use client";

import { useRef, useState } from "react";
import { toast } from "sonner";
import { withTicks } from "./plan-checklist";
import { tickAction } from "./use-completion-plan";

/**
 * Ticking, shown at once and put back if it doesn't save.
 *
 * Saves go one after another: each answer carries the plan's new version,
 * and "Change plan" has to start from the last one.
 */
export function usePlanTicks({ goals, onTicked, reload }) {
  const [ticks, setTicks] = useState({});
  const queue = useRef(Promise.resolve());
  const latest = useRef({});

  const tick = (id, done) => {
    const turn = {};
    latest.current[id] = turn;
    setTicks((t) => ({ ...t, [id]: done }));
    queue.current = queue.current.then(async () => {
      const r = await tickAction(id, done);
      const gone = !r.ok && r.error?.code === "not_found";
      if (r.ok) onTicked(r.data);
      else if (gone) await reload();
      // Ticked again meanwhile: what shows is that one's to settle.
      if (latest.current[id] === turn) {
        delete latest.current[id];
        setTicks(({ [id]: _settled, ...rest }) => rest);
      }
      if (gone) toast.error("That action isn't in your plan any more", { description: "It was changed somewhere else." });
      else if (!r.ok) toast.error(done ? "Couldn't tick that action" : "Couldn't untick that action", { description: r.error?.message });
    });
  };

  return { goals: withTicks(goals, ticks), saving: Object.keys(ticks).length > 0, tick };
}
