/** Sorting a table the agent wrote, whose cells are only text. Pure. */

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** What a cell sorts by: a day, a number, or its words. */
function keyOf(cell) {
  const text = String(cell ?? "").trim();
  const day = /^(\d{1,2}) ([a-z]{3})[a-z]*\.?(?: (\d{4}))?$/i.exec(text);
  const month = day ? MONTHS.indexOf(day[2].toLowerCase()) : -1;
  if (month >= 0) return Number(day[3] ?? 0) * 400 + month * 32 + Number(day[1]);
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return Date.parse(text);
  // "82%", "1,204", "3 of 12", "-4 h", but not "W12" or "2026-Q1".
  const number = /^[-+]?\d[\d,]*(?:\.\d+)?(?=$|[\s%])/.exec(text);
  return number ? Number(number[0].replaceAll(",", "")) : text;
}

function compare(a, b) {
  const [x, y] = [keyOf(a), keyOf(b)];
  if (typeof x === "number" && typeof y === "number") return x - y;
  return String(a ?? "").localeCompare(String(b ?? ""), undefined, { numeric: true, sensitivity: "base" });
}

const blank = (cell) => ["", "-", "n/a"].includes(String(cell ?? "").trim().toLowerCase());

/** `sort`: `{ column, down }` or null for the order they came in. Empty cells go last either way. */
export function sortRows(rows, sort) {
  if (!sort) return rows;
  const { column, down } = sort;
  return [...rows].sort((a, b) => blank(a[column]) - blank(b[column]) || (down ? -1 : 1) * compare(a[column], b[column]));
}

/** Up, then down, then as it came. */
export const nextSort = (sort, column) => (sort?.column !== column ? { column, down: false } : sort.down ? null : { column, down: true });

export const findRows = (rows, text) => {
  const words = text.trim().toLowerCase();
  return words ? rows.filter((r) => r.some((c) => String(c ?? "").toLowerCase().includes(words))) : rows;
};
