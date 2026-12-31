/** What the deliverables page says about each period and file. Pure. */

const OTHER_KEY = "other-files";
const MONTH = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

const KINDS = {
  pdf: "pdf",
  png: "image", jpg: "image", jpeg: "image", gif: "image", webp: "image",
  txt: "text", md: "text", csv: "text", json: "text",
  html: "page", htm: "page",
  docx: "words", xlsx: "words", xls: "words",
};

export const extensionOf = (name) => (name.includes(".") ? name.split(".").pop().toLowerCase() : "");

/** How a file can be shown: pdf, image, text, page, words (read by the server), or null. SVG runs scripts, so never. */
export const fileKind = (file) => KINDS[extensionOf(file.name)] ?? null;

/** The file that says most at a glance: one that can be drawn, else the first. */
export const coverFile = (files) => files.find((f) => fileKind(f) === "pdf" || fileKind(f) === "image") ?? files[0] ?? null;

export const day = (iso) => (iso ? DAY.format(new Date(iso)) : "");

/** A plan's own name, else the week, else the day. */
export const titleOf = (p) => p.title || p.label || day(p.start);

export const needsAttention = (p) => p.late || p.state === "missing" || p.state === "started";

export function periodBadge(p) {
  if (p.state === "missing") return { tone: "peach", label: "Missing" };
  if (p.state === "started") return { tone: "lemon", label: "Not finished" };
  if (p.late) return { tone: "peach", label: "Late" };
  if (p.state === "open") return { tone: "neutral", label: `Due ${day(p.dueOn)}` };
  return null;
}

/** "W48, 2 files". */
export function periodMeta(p) {
  const files = p.files.length > 0 ? `${p.files.length} ${p.files.length === 1 ? "file" : "files"}` : null;
  const when = p.title && p.label ? p.label : `${day(p.start)}${p.end !== p.start ? ` to ${day(p.end)}` : ""}`;
  return [when, files].filter(Boolean).join(", ");
}

/** What they said about it, in order of how much it tells: longest text first. */
export function saidIn(p) {
  const texts = [...p.fields.filter((f) => f.kind !== "checkbox").map((f) => f.value), p.note].filter(Boolean);
  return texts.sort((a, b) => b.length - a.length)[0] ?? p.summary ?? null;
}

/** The one to open with: the newest with a file, else the newest with anything. */
export const latestOf = (periods) =>
  periods.find((p) => p.files.length > 0) ?? periods.find((p) => p.state === "delivered") ?? null;

export function countLine(counts) {
  const parts = [`${counts.delivered} handed in`];
  if (counts.files > 0) parts.push(`${counts.files} ${counts.files === 1 ? "file" : "files"}`);
  if (counts.late > 0) parts.push(`${counts.late} late`);
  if (counts.started > 0) parts.push(`${counts.started} not finished`);
  if (counts.missing > 0) parts.push(`${counts.missing} missing`);
  return `${parts.join(", ")}.`;
}

/** Newest month first, as the periods come; files without a period stand last, under their own name. */
export function byMonth(periods) {
  const out = [];
  for (const p of periods) {
    const name = p.key === OTHER_KEY ? p.title : MONTH.format(new Date(`${p.start}T00:00:00Z`));
    if (out.at(-1)?.name !== name) out.push({ name, periods: [] });
    out.at(-1).periods.push(p);
  }
  return out;
}

/** Files without a period open in the reader like one. */
export function readable(data) {
  const other = data.otherFiles ?? [];
  if (other.length === 0) return data.periods;
  return [
    ...data.periods,
    {
      key: OTHER_KEY, label: null, title: "Other files", start: other[0].uploadedAt.slice(0, 10), end: other[0].uploadedAt.slice(0, 10),
      state: "delivered", late: false, due: null, dueOn: null, handedInAt: null, fields: [], items: [], note: null, summary: null,
      total: null, unit: null, files: other,
    },
  ];
}

/** Which period and file the address names. A link from the assistant carries only the file. */
export function openFrom(periods, params) {
  const fileId = params.get("file");
  const key = params.get("period");
  const period = periods.find((p) => (key ? p.key === key : fileId && p.files.some((f) => f.id === fileId)));
  if (!period) return null;
  return { period, file: period.files.find((f) => f.id === fileId) ?? coverFile(period.files) };
}

/** Where the API has what a report handed in for a goal. */
export const deliverablesPath = (userId, goalId) =>
  `/manager/reports/${encodeURIComponent(userId)}/goals/${encodeURIComponent(goalId)}/deliverables`;

/** The address of one period, and one file in it, on the page `here`. */
export const hrefIn = (here, period, file) =>
  `${here}?period=${encodeURIComponent(period.key)}${file ? `&file=${encodeURIComponent(file.id)}` : ""}`;

/** Text with its web addresses apart: [{ text, href? }]. */
export function withLinks(text) {
  return String(text)
    .split(/(https?:\/\/[^\s<>"]*[^\s<>".,;:!?)\]'])/g)
    .map((part, i) => (i % 2 === 0 ? { text: part } : { text: part.replace(/^https?:\/\/(www\.)?/, ""), href: part }))
    .filter((x) => x.text);
}
