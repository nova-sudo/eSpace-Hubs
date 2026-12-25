import test from "node:test";
import assert from "node:assert/strict";
import { hasArabic, joinLetters, layoutLine } from "./pdf-arabic.js";

const flat = (items) => items.map((i) => (i.items ? `[${flat(i.items)}]` : i.text.normalize("NFKC")) + (i.space ? "_" : "")).join("|");
const order = (text) => {
  const { rtl, items } = layoutLine(text);
  return `${rtl ? "rtl" : "ltr"} ${flat(items)}`;
};
const letters = (items) => items.map((i) => (i.items ? letters(i.items) : i.text.normalize("NFKC")) + (i.space ? " " : "")).join("");

test("an Arabic sentence runs from the right, with Latin words kept in their own order", () => {
  assert.equal(order("مع فريق CI/CD في"), "rtl مع_|فريق_|[CI/CD]_|في");
  assert.equal(order("راجعت merge requests اليوم"), "rtl راجعت_|[merge_|requests]_|اليوم");
});

test("Arabic inside an English sentence is one run from the right", () => {
  assert.equal(order("Paired with سارة أحمد today"), "ltr Paired_|with_|[سارة_|أحمد]_|today");
});

test("numbers follow the words before them, whole", () => {
  assert.equal(order("بنسبة 40% هذا"), "rtl بنسبة_|40%_|هذا");
  assert.equal(order("Took 1,234.5 ms"), "ltr Took_|1,234.5_|ms");
  assert.equal(order("وأنجزت ٣ أهداف"), "rtl وأنجزت_|٣_|أهداف");
});

test("brackets turn round in right-to-left text, and only there", () => {
  assert.equal(order("النشر (PR) تم"), "rtl النشر_|)|[PR]|(_|تم");
  assert.equal(order("Fixed (PR) it"), "ltr Fixed_|(|PR|)_|it");
});

test("letters take the form their neighbours call for", () => {
  assert.equal(joinLetters("بيت"), "\uFE91\uFEF4\uFE96"); // start, middle, end
  assert.equal(joinLetters("دار"), "\uFEA9\uFE8D\uFEAD"); // none of these joins the next
  assert.equal(joinLetters("لا"), "\uFEFB");
  assert.equal(joinLetters("بلا"), "\uFE91\uFEFC");
  assert.equal(joinLetters("بَي"), "\uFE91\u064E\uFEF2"); // a mark doesn't break the join
  assert.equal(joinLetters("پچ"), "\uFB58\uFB7B");
  assert.equal(joinLetters("PR 12"), "PR 12");
});

test("no letter is lost or added", () => {
  for (const s of [
    "هذا الربع ركزت على تقليل الأخطاء، وأنجزت ٣ أهداف من أصل 4 مع فريق CI/CD؟",
    "Łukasz: خفض الاختبارات غير المستقرة - 45 min, PR #318 done.",
    "دليلاً لاستعادة البيئات؛ وَشَارَكْتُهُ مع @sara",
    "3rd سارة's v2.1-beta",
  ]) assert.equal(letters(layoutLine(s).items).replace(/[()]/g, ""), s);
});

test("only text with Arabic needs this", () => {
  assert.equal(hasArabic("Team سارة"), true);
  assert.equal(hasArabic("José, ≥ 60"), false);
  assert.equal(hasArabic(null), false);
});

test("react-pdf can write every piece, export after export", async () => {
  const { createElement: h } = await import("react");
  const { Document, Font, Page, Text, renderToBuffer } = await import("@react-pdf/renderer");
  const { fileURLToPath } = await import("node:url");
  const { PDF_FONTS, registerPdfFonts } = await import("./pdf-fonts.js");
  const texts = [];
  const collect = (items) => items.forEach((i) => (i.items ? collect(i.items) : texts.push(i)));
  collect(
    layoutLine(
      "سارة أحمد وَشَارَكْتُهُ مُحَمَّد الله لله پژگچ ریویو ١٢٫٥٪ مشاركةـ لا لالا؟ آخر؛ إلا تم إصلاح خط النشر (PR #318) في 45 دقيقة، أهداف الأخطاء",
    ).items,
  );
  for (let turn = 0; turn < 2; turn++) {
    registerPdfFonts(Font, fileURLToPath(new URL("../../../../public/fonts/pdf", import.meta.url)));
    const words = texts.map((t, i) => h(Text, { key: i, style: { fontFamily: t.arabic ? PDF_FONTS[1] : PDF_FONTS[0] } }, t.text));
    const pdf = await renderToBuffer(h(Document, null, h(Page, { style: { fontFamily: PDF_FONTS[0] } }, words)));
    assert.ok(pdf.length > 5000);
  }
});
