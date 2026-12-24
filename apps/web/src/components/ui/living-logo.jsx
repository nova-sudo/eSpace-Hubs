import { cn } from "@/lib/cn";

/**
 * The agent's face: the eSpace Hubs mark with four bright tiles that breathe.
 * `state` is what the agent is doing: "rest", "work" (it spins), "hear" (the
 * tiles pulse to a voice) or "error" (the tiles turn orange). `glow` adds the
 * faint rainbow halo it wears while loading. Purely presentational; wrap it in
 * a button where it is pressed. Styles live in globals.css (.living-logo).
 */
export function LivingLogo({ size = 64, state = "rest", glow = false, className }) {
  return (
    <span className={cn("relative inline-grid place-items-center", className)} style={{ width: size, height: size }} aria-hidden="true">
      {glow ? <span className="logo-glow spark-conic" /> : null}
      <span className="living-logo h-full w-full" data-state={state}>
        <span className="tiles">
          <i />
          <i />
          <i />
          <i />
        </span>
      </span>
    </span>
  );
}
