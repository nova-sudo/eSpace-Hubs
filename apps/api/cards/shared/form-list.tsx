/** Several forms in one card: the first is open, a saved one says so and opens the next. */

import { useState } from "preact/hooks";
import type { FormModel } from "../../src/modules/mcp/form-model.js";
import { Badge, Row } from "../lib/index.js";
import { FormView, formKey, type Summary } from "./form.js";

export function FormList({ forms, onSaved }: { forms: FormModel[]; onSaved?: (form: FormModel) => void }) {
  const [saved, setSaved] = useState<ReadonlyMap<string, Summary>>(new Map());
  /** Subtitles of forms whose period was switched. */
  const [subtitles, setSubtitles] = useState<ReadonlyMap<string, string | null>>(new Map());
  if (forms.length === 1) return <FormView model={forms[0]!} onSaved={() => onSaved?.(forms[0]!)} />;
  const next = forms.find((f) => !saved.has(formKey(f)));
  return (
    <ul class="rows">
      {forms.map((f) => {
        const key = formKey(f);
        const done = saved.get(key);
        // A saved form isn't offered again: a second tap would log twice.
        if (done) {
          return <Row key={key} title={f.title} sub={[done.title, done.detail].filter(Boolean).join(". ")} badge={<Badge tone="mint">Saved</Badge>} />;
        }
        const isNext = f === next;
        return (
          // Remounted when its turn comes, so it opens by itself.
          <Row key={`${key}${isNext ? ":next" : ""}`} title={f.title} sub={subtitles.has(key) ? subtitles.get(key) : f.subtitle} defaultOpen={isNext}
            detail={
              <FormView model={f} heading={false}
                onSubtitle={(subtitle) => setSubtitles((s) => new Map(s).set(key, subtitle))}
                onSaved={(summary) => {
                  setSaved((s) => new Map(s).set(key, summary));
                  onSaved?.(f);
                }} />
            } />
        );
      })}
    </ul>
  );
}
