"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { Download, FileText, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { Badge, Button, Card, ConfirmDialog, IconButton, Label, SegmentedControl, Select } from "@/components/ui";
import { cn } from "@/lib/cn";
import { appendGoals, replaceGoals } from "./goals-store";
import { useGoals } from "./use-goals";
import {
  applyOrphanAssignments,
  mergeImport,
  parseImportFile,
} from "./import-parser";

/**
 * Import panel — drag-drop CSV/XLS files from Zoho People's "L1 View" and
 * "L2 View" exports, preview the parsed tree, then commit with replace /
 * append semantics.
 *
 * The parser auto-detects whether a file is L1 or L2 by column signature,
 * and each dropped file gets a level toggle so a mis-sniffed (or
 * unrecognized) file can be re-parsed as the other level. Orphaned L2s —
 * rows whose parent L1 isn't in the import — can be assigned to an L1
 * from a dropdown instead of being silently dropped.
 */
let _fileSeq = 0;

export function GoalsImport({ onClose }) {
  const inputRef = useRef(null);
  // [{ id, file, filename, detectedType, chosenType, rows, warning }]
  const [fileResults, setFileResults] = useState([]);
  const [orphanAssignments, setOrphanAssignments] = useState({}); // { l2Id: l1Id }
  // Append by default — replacing detaches every tracker and reading from
  // the current tree, which is the wrong default for "I added a file".
  const [mode, setMode] = useState("append"); // "replace" | "append"
  const [working, setWorking] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [askReplace, setAskReplace] = useState(false);
  const { total } = useGoals();

  const handleFiles = useCallback(async (files) => {
    if (!files || files.length === 0) return;
    setWorking(true);
    try {
      const results = await Promise.all(
        [...files].map(async (f) => {
          const r = await parseImportFile(f);
          return {
            id: `file-${++_fileSeq}`,
            file: f,
            filename: r.filename,
            detectedType: r.detectedType,
            chosenType: r.type,
            rows: r.rows,
            warning: r.warning,
          };
        }),
      );
      if (results.every((r) => r.rows.length === 0)) {
        toast.error("Nothing to import — check the file format.");
      }
      setFileResults((prev) => [...prev, ...results]);
    } finally {
      setWorking(false);
    }
  }, []);

  // Flip a file's level: re-parse the kept File with the forced type. A
  // forced parse that yields no rows means the file simply doesn't carry
  // the other level's columns — reject with a toast, keep current state.
  const flipFile = useCallback(
    async (id, newType) => {
      const entry = fileResults.find((f) => f.id === id);
      if (!entry || entry.chosenType === newType) return;
      setWorking(true);
      try {
        const r = await parseImportFile(entry.file, { forceType: newType });
        if (r.rows.length === 0) {
          toast.error(
            r.warning ||
              `${entry.filename}: no ${newType.toUpperCase()} rows found`,
          );
          return;
        }
        setFileResults((prev) =>
          prev.map((f) =>
            f.id === id
              ? { ...f, chosenType: newType, rows: r.rows, warning: undefined }
              : f,
          ),
        );
      } finally {
        setWorking(false);
      }
    },
    [fileResults],
  );

  const removeFile = useCallback((id) => {
    setFileResults((prev) => prev.filter((f) => f.id !== id));
  }, []);

  const clearAll = () => {
    setFileResults([]);
    setOrphanAssignments({});
  };

  // Merge is derived, in two memo layers: `baseMerged` re-runs only when
  // the file set changes (mergeImport mints fallback ids, so re-running it
  // on every assignment change would invalidate the assignment keys), and
  // `parsed` re-homes assigned orphans on top. Stale assignment ids after
  // a file change are ignored by applyOrphanAssignments — no pruning pass.
  const baseMerged = useMemo(() => {
    const l1Rows = [];
    const l2Rows = [];
    for (const f of fileResults) {
      if (f.chosenType === "l1") l1Rows.push(...f.rows);
      if (f.chosenType === "l2") l2Rows.push(...f.rows);
    }
    if (l1Rows.length === 0 && l2Rows.length === 0) return null;
    return mergeImport({ l1Rows, l2Rows });
  }, [fileResults]);

  const parsed = useMemo(
    () => (baseMerged ? applyOrphanAssignments(baseMerged, orphanAssignments) : null),
    [baseMerged, orphanAssignments],
  );

  const warnings = fileResults.map((f) => f.warning).filter(Boolean);

  const onInputChange = (e) => {
    handleFiles(e.target.files);
    // Allow re-selecting the same file
    e.target.value = "";
  };

  const commit = async () => {
    if (!parsed?.tree || committing) return;
    const orphans = parsed.stats.l2Unmatched;
    const orphanNote =
      orphans > 0 ? `. ${count(orphans, "goal")} left out` : "";
    setCommitting(true);
    try {
      if (mode === "replace") {
        // Wait for the PUT: a toast before it resolves claimed an import
        // that a 409 or a network error could still throw away.
        const res = await replaceGoals(parsed.tree);
        if (!res?.ok) {
          toast.error("Import didn't save", {
            description: res?.error?.message || "The server didn't respond. Nothing changed.",
          });
          return;
        }
        toast.success(`Imported ${count(parsed.stats.l1Count, "objective")} and ${count(parsed.stats.l2Matched, "goal")}${orphanNote}`);
      } else {
        const res = await appendGoals(parsed.tree);
        if (!res?.ok) {
          toast.error("Import didn't save", {
            description: res?.error?.message || "The server didn't respond. Nothing changed.",
          });
          return;
        }
        const addedL2 = res.added.reduce((n, l1) => n + (l1.l2s?.length || 0), 0);
        const dupes = res.skipped.length;
        if (res.added.length === 0) {
          toast.error(
            dupes > 0
              ? `Nothing added: you already have ${count(dupes, "objective")} with the same code.`
              : "Nothing to add.",
          );
          return;
        }
        toast.success(
          `Added ${count(res.added.length, "objective")} and ${count(addedL2, "goal")}${orphanNote}` +
            (dupes > 0 ? `. ${count(dupes, "objective")} you already have skipped (same code)` : ""),
        );
      }
      onClose?.();
    } finally {
      setCommitting(false);
    }
  };

  return (
    <Card className="p-6">
      <header className="mb-4 flex items-start justify-between gap-3">
        <div>
          <Label>Import file (Zoho export)</Label>
          <p className="mt-1 max-w-xl text-[13px] leading-[1.55] text-muted-fg">
            Drop the L1 View <code className="font-mono text-fg">.csv</code>{" "}
            and the L2 View <code className="font-mono text-fg">.xls</code>{" "}
            you exported from Zoho People → Performance. In Zoho, L1 is an
            objective and L2 is a goal under it. We work out which file is
            which (you can correct it) and match each goal to its objective by
            title.
          </p>
        </div>
        {onClose ? <IconButton label="Close" size="sm" onCard onClick={onClose}><X size={16} /></IconButton> : null}
      </header>

      <DropZone
        disabled={working}
        onDropFiles={handleFiles}
        onClick={() => inputRef.current?.click()}
      />
      <input
        ref={inputRef}
        type="file"
        accept=".csv,.xls,.xlsx,text/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        multiple
        onChange={onInputChange}
        className="hidden"
      />

      {fileResults.length > 0 ? (
        <FileList
          files={fileResults}
          disabled={working}
          onFlip={flipFile}
          onRemove={removeFile}
        />
      ) : null}

      {warnings.length > 0 ? (
        <Card tone="peach" radius="lg" className="mt-3">
          <ul className="text-[12px] text-peach-ink">
            {warnings.map((w, i) => (
              <li key={i} className="py-0.5">
                {w}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {parsed ? (
        <>
          <Preview
            parsed={parsed}
            baseOrphans={baseMerged?.unmatchedL2s || []}
            assignments={orphanAssignments}
            onAssign={(l2Id, l1Id) =>
              setOrphanAssignments((prev) => {
                if (!l1Id) {
                  const { [l2Id]: _dropped, ...rest } = prev;
                  return rest;
                }
                return { ...prev, [l2Id]: l1Id };
              })
            }
            l1Options={baseMerged?.tree.l1s || []}
          />
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
            <div className="flex flex-col gap-1">
              <ModeSwitch mode={mode} onChange={setMode} />
              <span className="text-[11.5px] leading-[1.4] text-muted-fg">
                {mode === "replace"
                  ? "Your current goals move to Past cycles. Their trackers and readings don't carry over."
                  : "Adds these objectives to yours. Ones with a code you already have are skipped."}
              </span>
            </div>
            <div className="flex gap-2">
              <Button variant="soft" size="sm" onClick={clearAll} disabled={committing}>
                Clear
              </Button>
              <Button size="sm" onClick={() => (mode === "replace" && total.l1s > 0 ? setAskReplace(true) : void commit())} disabled={committing}>
                <Upload size={14} />
                {committing
                  ? "Saving…"
                  : `${mode === "replace" ? "Replace with" : "Add"} ${count(parsed.stats.l1Count, "objective")}`}
              </Button>
            </div>
          </div>
        </>
      ) : null}

      <ConfirmDialog
        open={askReplace}
        title="Replace your goals with this import?"
        body={`Your ${count(total.l1s, "objective")} and ${count(total.l2s, "goal")} move to Past cycles, where you can still read them. Their trackers, readings and grades don't carry over. This can't be undone.`}
        confirmLabel="Replace goals"
        onClose={() => setAskReplace(false)}
        onConfirm={() => {
          setAskReplace(false);
          void commit();
        }}
      />
    </Card>
  );
}

const count = (n, noun) => `${n} ${noun}${n === 1 ? "" : "s"}`;

function DropZone({ onDropFiles, onClick, disabled }) {
  const [over, setOver] = useState(false);
  return (
    <button
      type="button"
      onClick={onClick}
      onDragEnter={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragOver={(e) => e.preventDefault()}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        setOver(false);
        onDropFiles(e.dataTransfer.files);
      }}
      disabled={disabled}
      className={cn(
        "flex w-full flex-col items-center justify-center gap-2 rounded-[var(--radius-lg)] px-6 py-10 transition-colors disabled:cursor-not-allowed disabled:opacity-50",
        over ? "bg-sky text-sky-ink" : "bg-card-alt hover:bg-card-alt/70",
      )}
    >
      <Download size={20} className={over ? "text-sky-ink" : "text-fg"} />
      <div className="text-[13px] font-medium">
        {disabled ? "Parsing…" : "Drop files or click to browse"}
      </div>
      <Label className={over ? "text-sky-ink" : undefined}>
        Accepts .csv · .xls · .xlsx · multi-file
      </Label>
    </button>
  );
}

/**
 * One row per dropped file: name, what the sniffer detected, an L1/L2
 * toggle to re-parse at the other level, and a remove button. The toggle
 * uses the shared SegmentedControl.
 */
function FileList({ files, disabled, onFlip, onRemove }) {
  return (
    <ul className="mt-3 flex flex-col gap-1.5">
      {files.map((f) => (
        <li
          key={f.id}
          className="flex flex-wrap items-center gap-2 rounded-[var(--radius-lg)] bg-card-alt px-3 py-2"
        >
          <FileText size={14} className="shrink-0 text-fg" />
          <span className="min-w-[140px] flex-1 truncate text-[12.5px]" title={f.filename}>
            {f.filename}
          </span>
          <Badge tone={f.detectedType ? "neutral" : "lemon"}>
            {f.detectedType ? `Looks like ${f.detectedType === "l1" ? "objectives" : "goals"}` : "Not recognized"}
          </Badge>
          <div className={disabled ? "pointer-events-none opacity-50" : undefined}>
            <SegmentedControl as="radiogroup" ariaLabel={`Import ${f.filename} as`}
              size="sm"
              options={[
                { value: "l1", label: "Objectives" },
                { value: "l2", label: "Goals" },
              ]}
              value={f.chosenType}
              onChange={(v) => onFlip(f.id, v)}
            />
          </div>
          <IconButton label={`Remove ${f.filename}`} size="sm" onCard onClick={() => onRemove(f.id)}>
            <X size={14} />
          </IconButton>
        </li>
      ))}
    </ul>
  );
}

function ModeSwitch({ mode, onChange }) {
  return (
    <SegmentedControl as="radiogroup" ariaLabel="Import mode"
      size="sm"
      onCard
      options={[
        { value: "replace", label: "Replace mine" },
        { value: "append", label: "Add to mine" },
      ]}
      value={mode}
      onChange={onChange}
    />
  );
}

// `tree`/`stats` come from the post-assignment merge, but the orphan panel
// lists the PRE-assignment orphans — an assigned row stays visible with its
// Select showing the chosen L1, so the user can change or clear it.
function Preview({ parsed, baseOrphans, assignments, onAssign, l1Options }) {
  const { tree, stats } = parsed;
  return (
    <div className="mt-4 rounded-[var(--radius-lg)] bg-card-alt p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <Label>Preview</Label>
        <div className="flex flex-wrap gap-2">
          <Badge tone="lav">{count(stats.l1Count, "objective")}</Badge>
          <Badge tone="mint">{count(stats.l2Matched, "goal")} matched</Badge>
          {stats.l2Unmatched > 0 ? (
            <Badge tone="lemon">{stats.l2Unmatched} without an objective</Badge>
          ) : null}
        </div>
      </div>

      <ul className="flex flex-col gap-2">
        {tree.l1s.map((l1) => (
          <li key={l1.id} className="rounded-[var(--radius-lg)] bg-card px-3 py-2">
            <div className="mb-1 flex items-start gap-2">
              <FileText size={14} className="mt-0.5 shrink-0 text-fg" />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline gap-2">
                  {l1.code ? (
                    <span className="font-mono text-[11px] font-bold text-muted-fg">
                      {l1.code}
                    </span>
                  ) : null}
                  <span className="text-[12.5px] font-medium">
                    {l1.weightage > 0 ? `${l1.weightage}% · ` : ""}
                    {l1.title || "Untitled"}
                  </span>
                </div>
              </div>
            </div>
            <div className="ml-5 text-[11.5px] text-muted-fg">
              {count(l1.l2s.length, "goal")}
            </div>
          </li>
        ))}
      </ul>

      {baseOrphans.length > 0 ? (
        <Card tone="lemon" radius="lg" className="mt-3">
          <Label className="mb-1 text-lemon-ink">
            {count(baseOrphans.length, "goal")} without a matching objective
          </Label>
          <p className="mb-2 text-[11.5px] leading-[1.4] text-lemon-ink">
            Choose an objective for each one. Goals you leave out are not
            imported.
          </p>
          <ul className="flex flex-col gap-1.5">
            {baseOrphans.map((l2) => (
              <li key={l2.id} className="flex items-center gap-2">
                <span
                  className="min-w-0 flex-1 truncate text-[12px] text-lemon-ink"
                  title={l2.parentTitle ? `Zoho parent: ${l2.parentTitle}` : undefined}
                >
                  {l2.code ? (
                    <span className="mr-1.5 font-mono text-[11px] font-bold">{l2.code}</span>
                  ) : null}
                  {l2.title || "Untitled"}
                </span>
                <Select
                  size="sm"
                  aria-label={`Objective for ${l2.title || l2.code || "row"}`}
                  value={assignments[l2.id] || ""}
                  onChange={(e) => onAssign(l2.id, e.target.value)}
                >
                  <option value="">Leave out</option>
                  {l1Options.map((l1) => (
                    <option key={l1.id} value={l1.id}>
                      {l1.code ? `${l1.code} ` : ""}
                      {l1.title || "Untitled"}
                    </option>
                  ))}
                </Select>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}
