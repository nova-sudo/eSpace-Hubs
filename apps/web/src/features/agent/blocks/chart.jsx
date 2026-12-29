import { cn } from "@/lib/cn";
import { chartGeometry } from "./chart-geometry";

/** Names under the plot, and points that can each carry their number. */
const LABELS = 6;
const DIRECT = 12;

const said = (p) => (p.value === null ? "nothing saved" : p.value.toLocaleString());

/** Horizontal bars, a period to a line. */
function Rows({ points, geometry, target }) {
  return (
    <div aria-hidden="true" className="grid grid-cols-[auto_1fr_auto] items-center gap-x-3 gap-y-1.5">
      {points.map((p, i) => (
        <div key={i} className="contents">
          <span className="whitespace-nowrap text-[12px] text-muted-fg">{p.label}</span>
          <span className="relative block h-5">
            <span
              className={cn("block h-full", p.value === null ? "rounded-[4px] bg-track opacity-60" : "rounded-r-[4px] bg-ink")}
              style={p.value === null ? undefined : { width: `${geometry.heights[i]}%` }}
            />
            {target ? <span className="absolute -inset-y-[3px] w-0.5 bg-muted-fg shadow-[0_0_0_1px_var(--card)]" style={{ left: `calc(${geometry.target}% - 1px)` }} /> : null}
          </span>
          {/* In a column of their own, so no number stands on the target. */}
          <span className="text-right text-[12px] font-bold tabular-nums">{p.value === null ? "" : said(p)}</span>
        </div>
      ))}
    </div>
  );
}

/** Columns, a line or a filled line, on the same ground with the same names under it. */
function Plot({ form, points, geometry, target, newest }) {
  const direct = points.length <= DIRECT;
  const step = Math.ceil(points.length / LABELS);
  const last = points.length - 1;
  const drawn = form === "line" || form === "area";
  // Too many to name them all: the newest, and the highest where it has room.
  const highest = points.reduce((best, p, i) => (p.value !== null && (best < 0 || p.value > points[best].value) ? i : best), -1);
  const isNamed = (i) => direct || i === newest || (i === highest && newest - i >= points.length / LABELS);
  return (
    <div aria-hidden="true">
      {/* The room above is for the number on the highest point. */}
      <div className="relative h-[170px] border-b border-line pt-6">
        <div className="relative h-full">
          {drawn ? (
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
              {form === "area" ? <path d={geometry.area} className="fill-ink opacity-10" /> : null}
              <path d={geometry.line} fill="none" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" className="stroke-ink" />
            </svg>
          ) : null}
          {target ? (
            <span className="absolute inset-x-0 h-0.5 bg-muted-fg shadow-[0_0_0_1px_var(--card)]" style={{ bottom: `calc(${geometry.target}% - 1px)` }} />
          ) : null}
          <div className={cn("relative flex h-full items-end", !drawn && "gap-0.5")}>
            {points.map((p, i) => {
              const bottom = `${geometry.heights[i]}%`;
              const named = isNamed(i);
              return (
                <span key={i} title={`${p.label}: ${said(p)}`} className="group relative flex h-full min-w-0 flex-1 items-end justify-center">
                  {p.value === null ? (
                    <span className={cn("h-full w-full bg-track opacity-60", !drawn && "max-w-6 rounded-t-[4px]")} />
                  ) : drawn ? (
                    <span
                      className={cn(
                        "absolute left-1/2 size-2 -translate-x-1/2 translate-y-1/2 rounded-full bg-ink shadow-[0_0_0_2px_var(--card)]",
                        !named && !geometry.alone[i] && "opacity-0 group-hover:opacity-100",
                      )}
                      style={{ bottom }}
                    />
                  ) : (
                    <span className="w-full max-w-6 rounded-t-[4px] bg-ink transition-opacity group-hover:opacity-70" style={{ height: bottom }} />
                  )}
                  {p.value !== null && named ? (
                    <span
                      className={cn(
                        "absolute left-1/2 z-[1] -translate-x-1/2 whitespace-nowrap rounded-[4px] bg-card px-1 text-[11.5px] font-bold leading-none tabular-nums",
                        drawn ? "mb-2" : "mb-1",
                      )}
                      style={{ bottom }}
                    >
                      {said(p)}
                    </span>
                  ) : null}
                </span>
              );
            })}
          </div>
        </div>
      </div>
      <div className={cn("mt-1.5 flex", !drawn && "gap-0.5")}>
        {points.map((p, i) => (
          <span key={i} className="flex h-4 min-w-0 flex-1 justify-center whitespace-nowrap text-[11.5px] text-muted-fg">
            {(last - i) % step === 0 ? p.label : ""}
          </span>
        ))}
      </div>
    </div>
  );
}

/**
 * Something over time, filled in by the server and drawn in the form the agent
 * picked. One series, so it is ink and the target is a named line. What is
 * shaded is a period with nothing saved, which isn't a zero.
 */
export function Chart({ title, form = "columns", points, current, target, note }) {
  const geometry = chartGeometry({ form, points, target });
  const newest = points.findLastIndex((p) => p.value !== null);
  const notes = [
    points.some((p) => p.value === null) ? "Shaded: nothing saved." : null,
    geometry.floor > 0 ? `The scale starts at ${geometry.floor.toLocaleString()}, not at zero.` : null,
    note,
  ].filter(Boolean);
  return (
    <figure className="m-0">
      {current ? (
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <p>
            <span className="text-[24px] font-extrabold leading-none tracking-[-0.02em] tabular-nums">{current.text}</span>{" "}
            <span className="text-[12.5px] text-muted-fg">in {current.at}</span>
          </p>
          {target ? (
            <p className="flex items-center gap-2 text-[12.5px] font-semibold text-muted-fg">
              <span aria-hidden="true" className={cn("rounded-full bg-muted-fg", form === "rows" ? "h-4 w-0.5" : "h-0.5 w-5")} />
              {target.text}
            </p>
          ) : null}
        </div>
      ) : null}
      {form === "rows" ? (
        <Rows points={points} geometry={geometry} target={target} />
      ) : (
        <Plot form={form} points={points} geometry={geometry} target={target} newest={newest} />
      )}
      {notes.length > 0 ? <figcaption className="mt-2.5 text-[12.5px] text-muted-fg">{notes.join(" ")}</figcaption> : null}
      <table className="sr-only">
        <caption>{`${title ?? "Values over time"}${target ? `. ${target.text}` : ""}`}</caption>
        <tbody>
          {points.map((p, i) => (
            <tr key={i}>
              <th scope="row">{p.label}</th>
              <td>{p.value === null ? "Nothing saved" : p.value.toLocaleString()}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
