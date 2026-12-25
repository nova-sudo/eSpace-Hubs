"use client";

import { Card, Checkbox, Field, Input, Label } from "@/components/ui";

const SECTION_TOGGLES = [
  ["narrative", "Summary"],
  ["goals", "Goal readings"],
];

export function ConfigPanel({ level, setLevel, include, setInclude, rangeLabel }) {
  return (
    <div className="flex flex-col gap-4">
      <Card data-fly className="flex flex-col gap-4">
        <div className="text-[15px] font-bold text-fg">Set up the document</div>

        <Field label="Window">
          <div className="flex h-11 items-center rounded-[var(--radius-lg)] bg-card-alt px-3.5 text-[13.5px] text-muted-fg">
            {rangeLabel}
          </div>
        </Field>

        <Field
          label="Your career level"
          hint="Printed in the title. Leave it blank to skip it."
        >
          <Input
            value={level}
            onChange={(e) => setLevel(e.target.value)}
            placeholder="e.g. Senior engineer"
            maxLength={100}
          />
        </Field>

        <div>
          <Label className="mb-2 block">Include sections</Label>
          <div className="flex flex-col gap-2.5">
            {SECTION_TOGGLES.map(([id, label]) => (
              <div key={id} className="flex items-center gap-2.5">
                <Checkbox
                  checked={include[id]}
                  onChange={() => setInclude({ ...include, [id]: !include[id] })}
                  label={label}
                />
                <span className="text-[13.5px] text-fg">{label}</span>
              </div>
            ))}
          </div>
        </div>
      </Card>

      <div className="px-1 text-[12px] leading-[1.6] text-muted-fg">
        <div className="mb-1 text-[12px] font-bold text-fg">Where this goes</div>
        Download .md and Export PDF build the file in your browser. Submit packet saves a
        frozen copy to eSpace Hubs for your manager: your summary, starred proof and goal
        readings, as the preview shows them.
      </div>
    </div>
  );
}
