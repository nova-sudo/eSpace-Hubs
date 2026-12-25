/**
 * Text the PDF can print. It carries Manrope (Latin, Greek, Cyrillic) and Noto
 * Sans Arabic, see `pdf-fonts.js`. Symbols become words, which read better in
 * a review than "≥ 60". What neither font holds (emoji, Chinese) becomes one
 * "?" and is reported by `unprintable`, so the page can say so. Pure.
 */

const WORDS = [
  [/≥\s*/g, "at least "],
  [/≤\s*/g, "at most "],
  [/≠\s*/g, "not "],
  [/≈\s*/g, "about "],
  [/Σ\s*/g, "total "],
  [/\s*(?:→|⇒|➔|➜)\s*/g, " to "],
  [/↓\s*/g, "down "],
  [/↑\s*/g, "up "],
  [/−/g, "-"],
  [/[✓✔✅]\uFE0F?/g, "done"],
  [/[\u00A0\u2002-\u200A\u202F]/g, " "],
  [/[\u200B-\u200F\u2060\uFEFF\uFE0F]/g, ""],
  [/[‐‑‒]/g, "-"],
];

/** Letters that don't come apart into a base letter and a mark. */
const LETTERS = { ŧ: "t", Ŧ: "T", ŋ: "n", Ŋ: "N", ĸ: "k", Ə: "E" };

/** What the two fonts hold, checked against the files by the test. */
const PRINTABLE =
  /[\n\t\u0020-\u007E\u00A1-\u0113\u0116-\u012B\u012E-\u0131\u0134-\u0137\u0139-\u013E\u0141-\u0148\u014C-\u014D\u0150-\u017E\u0218-\u021B\u0259\u0384-\u038A\u038C\u038E-\u03A1\u03A3-\u03CE\u0400-\u045F\u0490-\u0491\u0600-\u06FF\u0750-\u077F\u1E80-\u1E85\u1E9E\u1EA0-\u1EF9\u2013-\u2014\u2018-\u201A\u201C-\u2022\u2026\u2030\u2039-\u203A\u20AC\u2116\u2122\uFB50-\uFBC2\uFBD3-\uFD8F\uFD92-\uFDC7\uFDF0-\uFDFF\uFE70-\uFE74\uFE76-\uFEFC]/;

function plain(char) {
  if (PRINTABLE.test(char)) return char;
  if (LETTERS[char]) return LETTERS[char];
  const base = char.normalize("NFKD").replace(/\p{M}/gu, "");
  return base && [...base].every((c) => PRINTABLE.test(c)) ? base : null;
}

/** Does this text read right to left? Decided by its first letter, as browsers do. */
export function isRtl(text) {
  const first = String(text ?? "").match(/\p{L}/u)?.[0];
  return !!first && /\p{Script=Arabic}/u.test(first);
}

const spelled = (text) => WORDS.reduce((s, [from, to]) => s.replace(from, to), String(text ?? "").normalize("NFC"));

export function pdfText(text) {
  let gap = false;
  let out = "";
  for (const char of spelled(text)) {
    const p = plain(char);
    if (p != null) {
      out += p;
      if (p.trim()) gap = false;
    } else if (!gap) {
      out += "?";
      gap = true;
    }
  }
  return gap ? out.trimEnd() : out;
}

const hasGap = (text) => [...spelled(text)].some((char) => plain(char) == null);

/** Does any text in this document need letters the PDF doesn't have (emoji, Chinese)? */
export function unprintable(value) {
  if (typeof value === "string") return hasGap(value);
  if (Array.isArray(value)) return value.some(unprintable);
  return value && typeof value === "object" ? Object.values(value).some(unprintable) : false;
}
