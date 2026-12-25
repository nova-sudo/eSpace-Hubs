/**
 * Puts text that holds Arabic in reading order, as rows of short pieces, with
 * its letters already joined.
 *
 * react-pdf 4.5 can't be given Arabic as it is. It loses count of the letters
 * when a font swaps or splits them (a crash, or a dropped "لا"), and it
 * misplaces them when it reorders a line that also holds Latin or a second
 * font. So `joinLetters` picks each letter's joined form itself, the PDF's
 * Arabic font ships without its substitution table, and the document lays
 * one-script pieces side by side and lets the row wrap. The order is the part
 * of the Unicode bidi rules that review text needs: words keep the direction
 * of their script, numbers follow the words before them, and punctuation
 * follows its neighbours. Pure: strings in, `{ rtl, items }` out.
 *
 * An item is `{ text, arabic, space }`, or `{ rtl, items, space }` for a run
 * that reads against the paragraph. `space` means a space follows it.
 */

import { isRtl } from "./pdf-text";

const ARABIC = /\p{Script=Arabic}/u;

export const hasArabic = (text) => ARABIC.test(String(text ?? ""));

const NUMBER = /^[\d٠-٩۰-۹]+(?:[.,:/\-٫٬][\d٠-٩۰-۹]+)*[%٪]?/u;
const LETTERS_AR = /^(?:(?![،؛؟٠-٩۰-۹٪٫٬])[\p{Script=Arabic}\p{M}ـ])+/u;
const LETTERS_OTHER = /^(?:(?!\p{Script=Arabic})[\p{L}\p{M}\d_@#&+'’./\-](?![،؛؟]))+/u;
const MIRROR = { "(": ")", ")": "(", "[": "]", "]": "[", "{": "}", "}": "{", "<": ">", ">": "<", "«": "»", "»": "«", "‹": "›", "›": "‹" };

// Each letter's joined forms, in Unicode's order: alone, end, start, middle.
// Letters with two forms never join the letter after them.
const FORMS = new Map();
for (const [from, to] of [[0xfe80, 0xfefc], [0xfb50, 0xfbb1], [0xfbd3, 0xfbff]]) {
  for (let c = from; c <= to; c++) {
    const form = String.fromCharCode(c);
    const letters = form.normalize("NFKC");
    if (letters === form || [...letters].length > 2) continue;
    if (!FORMS.has(letters)) FORMS.set(letters, []);
    FORMS.get(letters).push(form);
  }
}
const TATWEEL = "ـ";
const isMark = (c) => /\p{M}/u.test(c);
const joinsNext = (c) => c === TATWEEL || FORMS.get(c)?.length === 4;
const joinsPrevious = (c) => c === TATWEEL || FORMS.get(c)?.length >= 2;

/** The same text with every Arabic letter in the form its neighbours call for. */
export function joinLetters(text) {
  const chars = [...String(text).normalize("NFC")];
  const neighbour = (i, step) => {
    let at = i + step;
    while (chars[at] && isMark(chars[at])) at += step;
    return chars[at];
  };
  let out = "";
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i];
    const before = neighbour(i, -1);
    const back = !!before && joinsNext(before) && joinsPrevious(c);
    const lamAlef = c === "ل" ? FORMS.get(c + chars[i + 1]) : null;
    if (lamAlef) {
      out += lamAlef[back ? 1 : 0];
      i += 1;
      continue;
    }
    const forms = FORMS.get(c);
    const after = neighbour(i, 1);
    const on = !!after && joinsNext(c) && joinsPrevious(after);
    out += forms ? (forms[(on ? 2 : 0) + (back ? 1 : 0)] ?? c) : c;
  }
  return out;
}

const isArabicLetter = (c) => ARABIC.test(c) && /[\p{L}\p{M}]/u.test(c);

/** Cut a word into pieces of one kind: R (Arabic), L (other letters), N (number), P (punctuation). */
function pieces(word) {
  const out = [];
  let rest = word;
  while (rest) {
    const first = String.fromCodePoint(rest.codePointAt(0));
    let kind = "P";
    let text = first;
    if (isArabicLetter(first)) {
      kind = "R";
      text = rest.match(LETTERS_AR)?.[0] || first;
    } else if (NUMBER.test(rest) && !/^\d+\p{L}/u.test(rest)) {
      kind = "N";
      text = rest.match(NUMBER)[0];
    } else if (/[\p{L}\d@#]/u.test(first)) {
      kind = "L";
      text = rest.match(LETTERS_OTHER)?.[0] || first;
    }
    out.push({ text, kind, space: false });
    rest = rest.slice(text.length);
  }
  return out;
}

export function layoutLine(text) {
  const rtl = isRtl(text);
  const all = [];
  for (const word of String(text).split(/\s+/).filter(Boolean)) {
    const cut = pieces(word);
    cut.at(-1).space = true;
    all.push(...cut);
  }
  if (all.length) all.at(-1).space = false;

  // Which way each piece runs.
  let strong = rtl;
  for (const p of all) {
    if (p.kind === "R") strong = true;
    else if (p.kind === "L") strong = false;
    if (p.kind !== "P") p.dir = strong;
  }
  all.forEach((p, i) => {
    if (p.kind !== "P") return;
    const before = i ? all[i - 1].dir : rtl;
    const after = all.slice(i + 1).find((x) => x.kind !== "P")?.dir ?? rtl;
    p.dir = before === after ? before : rtl;
  });

  const items = [];
  for (const p of all) {
    const item = {
      text: p.kind === "R" ? joinLetters(p.text) : p.dir && p.kind === "P" ? (MIRROR[p.text] ?? p.text) : p.text,
      arabic: ARABIC.test(p.text) || /[،؛؟٠-٩٪]/.test(p.text),
      space: p.space,
    };
    if (p.dir === rtl) {
      items.push(item);
      continue;
    }
    let run = items.at(-1);
    if (!run?.items || all.indexOf(p) === 0) items.push((run = { rtl: p.dir, items: [], space: false }));
    run.items.push(item);
    run.space = item.space;
  }
  // The space after a run belongs to the paragraph, not to the run's far end.
  for (const it of items) if (it.items) it.items.at(-1).space = false;
  return { rtl, items };
}
