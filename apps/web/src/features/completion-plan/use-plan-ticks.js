"use client";

import { useRef, useState } from "react";
import { toast } from "sonner";
import { notMovedLine, withDue } from "./move-action";
import { withTicks } from "./plan-checklist";
import { dayOf } from "./plan-editor";
import { keepPlanMove, tickAction } from "./use-completion-plan";

const without = (id) => ({ [id]: _settled, ...rest }) => rest;

/**
 * Ticking and re-dating on the plan itself, shown at once and put back if it
 * doesn't save.
 *
 * Saves go one after another: each answer carries the plan's new version,
 * and "Change plan" has to start from the last one. A date is saved as the
 * agent's Keep saves one: over the latest plan, and only if the action is still
 * on the day it is being moved from.
 */
export function usePlanTicks({ goals, onTicked, reload }) {
  const [ticks, setTicks] = useState({});
  const [dates, setDates] = useState({});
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
        setTicks(without(id));
      }
      if (gone) toast.error("That action isn't in your plan any more", { description: "It was changed somewhere else." });
      else if (!r.ok) toast.error(done ? "Couldn't tick that action" : "Couldn't untick that action", { description: r.error?.message });
    });
  };

  /** `to` is null for no date. One date at a time per action: its card can't change it again until it settles. */
  const setDate = (id, from, to) => {
    setDates((d) => ({ ...d, [id]: to }));
    queue.current = queue.current.then(async () => {
      const r = await keepPlanMove({ actionId: id, from, to });
      setDates(without(id));
      if (r.status !== "kept") toast.error(notMovedLine(r, dayOf()));
    });
  };

  const dated = Object.entries(dates).reduce((g, [id, due]) => withDue(g, id, due), goals);
  return {
    goals: withTicks(dated, ticks),
    saving: Object.keys(ticks).length > 0 || Object.keys(dates).length > 0,
    savingDate: (id) => id in dates,
    tick,
    setDate,
  };
}
