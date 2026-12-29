"use client";

/** A table the agent wrote. Its headings sort it, and a long one can be searched. */

import { useState } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { Input } from "@/components/ui";
import { cn } from "@/lib/cn";
import { findRows, nextSort, sortRows } from "./table-sort";
import { FOCUS } from "./tones";

/** From this many rows on, looking for one by eye takes longer than typing. */
const SEARCH_FROM = 8;

export function Table({ columns, rows }) {
  const [sort, setSort] = useState(null);
  const [text, setText] = useState("");
  const shown = sortRows(findRows(rows, text), sort);
  return (
    <>
      {rows.length >= SEARCH_FROM ? (
        <Input value={text} onChange={(e) => setText(e.target.value)} type="search" aria-label="Find in this table" placeholder="Find in this table" className="mb-3 max-w-[260px]" />
      ) : null}
      <div className="-mx-6 overflow-x-auto px-6" tabIndex={0} role="group" aria-label="Table">
        <table className="w-full text-left text-[13.5px]">
          <thead>
            <tr>
              {columns.map((c, i) => {
                const on = sort?.column === i;
                const Arrow = sort?.down ? ArrowDown : ArrowUp;
                return (
                  <th key={i} scope="col" aria-sort={on ? (sort.down ? "descending" : "ascending") : undefined} className="pb-2 pr-4 text-[12px] font-semibold text-muted-fg last:pr-0">
                    <button type="button" onClick={() => setSort(nextSort(sort, i))} className={cn("link-target inline-flex items-center gap-1 rounded-[4px] text-left hover:text-fg", on && "text-fg", FOCUS)}>
                      {c}
                      <Arrow size={12} aria-hidden="true" className={on ? undefined : "invisible"} />
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {shown.map((r, i) => (
              <tr key={i} className="border-t border-line">
                {columns.map((_, j) => (
                  <td key={j} className={cn("py-2.5 pr-4 align-top last:pr-0", j === 0 && "font-semibold")}>
                    {r[j] ?? ""}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {shown.length === 0 ? <p role="status" className="py-4 text-[13px] text-muted-fg">Nothing in this table says “{text.trim()}”.</p> : null}
      </div>
    </>
  );
}
