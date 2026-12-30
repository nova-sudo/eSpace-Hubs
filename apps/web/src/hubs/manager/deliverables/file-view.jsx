"use client";

/** One file drawn on the page: a small cover for the gallery, or the whole thing for the reader. */

import { useEffect, useRef, useState } from "react";
import { Download, File, FileSpreadsheet, FileText, Presentation } from "lucide-react";
import { Button, Loading } from "@/components/ui";
import { evidenceFileUrl } from "@/features/goal-widgets";
import { cn } from "@/lib/cn";
import { drawPage, fileText, imageUrl, openPdf } from "./file-bytes";
import { extensionOf, fileKind } from "./model";

const ICONS = {
  doc: FileText, docx: FileText, md: FileText, txt: FileText, html: FileText,
  xls: FileSpreadsheet, xlsx: FileSpreadsheet, csv: FileSpreadsheet,
  ppt: Presentation, pptx: Presentation,
};

/** `load` runs again when `key` changes; what it returned is let go through `release`. */
function useLoaded(key, load, release) {
  const [state, setState] = useState({ key: null, value: null, failed: false });
  const fns = useRef({ load, release });
  fns.current = { load, release };
  useEffect(() => {
    if (!key) return undefined;
    let live = true;
    let got = null;
    fns.current.load().then(
      (value) => {
        if (!live) return fns.current.release?.(value);
        got = value;
        setState({ key, value, failed: false });
      },
      () => live && setState({ key, value: null, failed: true }),
    );
    return () => {
      live = false;
      if (got !== null) fns.current.release?.(got);
    };
  }, [key]);
  return state.key === key ? state : { key, value: null, failed: false };
}

const closePdf = (pdf) => void pdf.loadingTask.destroy();

/** True once the element has come near the screen, so thirteen PDFs don't load at once. */
function useNear() {
  const ref = useRef(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (near || !ref.current) return undefined;
    const seen = new IntersectionObserver(([e]) => e.isIntersecting && setNear(true), { rootMargin: "300px" });
    seen.observe(ref.current);
    return () => seen.disconnect();
  }, [near]);
  return [ref, near];
}

function PdfPage({ pdf, number, label, className }) {
  const box = useRef(null);
  const canvas = useRef(null);
  const [near, setNear] = useState(false);
  const [width, setWidth] = useState(0);
  const [shape, setShape] = useState(null);

  useEffect(() => {
    const el = box.current;
    const seen = new IntersectionObserver(([e]) => e.isIntersecting && setNear(true), { rootMargin: "800px" });
    // Whole steps, so dragging the window doesn't redraw at every pixel.
    const sized = new ResizeObserver(([e]) => setWidth(Math.ceil(e.contentRect.width / 40) * 40));
    seen.observe(el);
    sized.observe(el);
    return () => {
      seen.disconnect();
      sized.disconnect();
    };
  }, []);

  useEffect(() => {
    if (!near || !width) return undefined;
    let live = true;
    let drawing = null;
    pdf.getPage(number).then((page) => {
      if (!live || !canvas.current) return;
      const { width: w, height: h } = page.getViewport({ scale: 1 });
      setShape(w / h);
      drawing = drawPage(page, canvas.current, width);
    }, () => {});
    return () => {
      live = false;
      drawing?.stop();
    };
  }, [pdf, number, near, width]);

  return (
    <div ref={box} className={cn("w-full overflow-hidden bg-paper", className)} style={{ aspectRatio: shape ?? 0.707 }}>
      <canvas ref={canvas} role="img" aria-label={label} className="block h-full w-full" />
    </div>
  );
}

function PlainCover({ file }) {
  const Icon = ICONS[extensionOf(file.name)] ?? File;
  return (
    <span className="m-auto flex flex-col items-center gap-2 px-4 text-center">
      <Icon size={30} strokeWidth={1.6} aria-hidden="true" />
      <span className="text-[12.5px] font-bold uppercase">{extensionOf(file.name) || "file"}</span>
    </span>
  );
}

const SHEET = "mx-auto w-[74%] overflow-hidden rounded-t-[8px]";
const SHEET_SHADOW = { boxShadow: "var(--shadow-card)" };

/** The first page, picture or lines of a file, inside a cover. Decoration: the tile's text names it. */
export function FileCover({ file, userId }) {
  const [ref, near] = useNear();
  const kind = fileKind(file);
  const drawn = useLoaded(
    near && kind ? `${file.id}:${kind}` : null,
    () => (kind === "pdf" ? openPdf(file) : kind === "image" ? imageUrl(file) : fileText(file, kind, userId)),
    (value) => (kind === "pdf" ? closePdf(value) : kind === "image" ? URL.revokeObjectURL(value) : undefined),
  );
  let body = <PlainCover file={file} />;
  if (drawn.value && kind === "pdf") {
    body = (
      <span className={cn(SHEET, "mt-5 block")} style={SHEET_SHADOW}>
        <PdfPage pdf={drawn.value} number={1} />
      </span>
    );
  } else if (drawn.value && kind === "image") {
    // eslint-disable-next-line @next/next/no-img-element -- a private file, drawn from memory
    body = <img src={drawn.value} alt="" className="h-full w-full object-cover object-top" />;
  } else if (drawn.value) {
    body = (
      <span className={cn(SHEET, "mt-5 block h-full whitespace-pre-line bg-paper p-4 text-left text-[11px] leading-[1.55] text-paper-ink")} style={SHEET_SHADOW}>
        {drawn.value.slice(0, 700)}
      </span>
    );
  }
  return (
    <span ref={ref} aria-hidden="true" className="flex h-full w-full">
      {body}
    </span>
  );
}

function CannotShow({ file, children }) {
  return (
    <div className="m-auto flex max-w-[42ch] flex-col items-center gap-3 px-5 py-20 text-center">
      <p className="text-[15px] font-bold text-fg">{children}</p>
      <p className="text-[13px] text-muted-fg">Download it to open it on your computer.</p>
      <Button as="a" href={evidenceFileUrl(file.id)} download={file.name}>
        <Download size={15} /> Download {file.name}
      </Button>
    </div>
  );
}

/** The whole file. */
export function FileReader({ file, userId }) {
  const kind = fileKind(file);
  const { value, failed } = useLoaded(
    kind ? `${file.id}:${kind}` : null,
    () => (kind === "pdf" ? openPdf(file) : kind === "image" ? imageUrl(file) : fileText(file, kind, userId)),
    (v) => (kind === "pdf" ? closePdf(v) : kind === "image" ? URL.revokeObjectURL(v) : undefined),
  );
  if (!kind) return <CannotShow file={file}>This kind of file can&apos;t be shown here.</CannotShow>;
  if (failed) return <CannotShow file={file}>This file couldn&apos;t be shown.</CannotShow>;
  if (value === null) return <div className="m-auto py-24"><Loading label="Opening the file…" /></div>;
  if (kind === "pdf") {
    return (
      <div className="mx-auto grid w-full max-w-[860px] gap-4">
        {Array.from({ length: value.numPages }, (_, i) => (
          <PdfPage key={i} pdf={value} number={i + 1} label={`${file.name}, page ${i + 1} of ${value.numPages}`} className="rounded-[8px]" />
        ))}
      </div>
    );
  }
  if (kind === "image") {
    // eslint-disable-next-line @next/next/no-img-element -- a private file, drawn from memory
    return <img src={value} alt={file.name} className="mx-auto max-w-full rounded-[8px]" />;
  }
  return (
    <div dir="auto" className="mx-auto w-full max-w-[860px] whitespace-pre-wrap rounded-[8px] bg-paper p-6 text-[14px] leading-[1.65] text-paper-ink [overflow-wrap:anywhere] sm:p-10">
      {value}
    </div>
  );
}
