import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as fontkit from "fontkit";
import { isRtl, pdfText, unprintable } from "./pdf-text.js";

test("symbols the PDF font lacks are printed as words", () => {
  assert.equal(pdfText("≥ 60"), "at least 60");
  assert.equal(pdfText("≤ 2 per quarter"), "at most 2 per quarter");
  assert.equal(pdfText("Σ 275"), "total 275");
  assert.equal(pdfText("23 → 7 (↓ 16)"), "23 to 7 (down 16)");
});

test("accented names keep their marks", () => {
  assert.equal(pdfText("Zoë Müller-Ångström, José"), "Zoë Müller-Ångström, José");
  assert.equal(pdfText("Zoe\u0308"), "Zoë");
  assert.equal(pdfText("Łukasz Dvořák, Işıl Gökçe"), "Łukasz Dvořák, Işıl Gökçe");
  assert.equal(pdfText("“quoted” – fine… €5"), "“quoted” – fine… €5");
});

test("Arabic is kept, and set from the right when a text starts with it", () => {
  assert.equal(pdfText("سارة أحمد، ٣ أهداف"), "سارة أحمد، ٣ أهداف");
  assert.equal(isRtl("سارة fixed the build"), true);
  assert.equal(isRtl("12 · سارة"), true);
  assert.equal(isRtl("Team سارة"), false);
  assert.equal(isRtl("60"), false);
  assert.equal(unprintable(["سارة"]), false);
});

test("text that can't be printed is one mark, and is reported", () => {
  assert.equal(pdfText("Shipped 🎉🎉"), "Shipped ?");
  assert.equal(pdfText("Team 中文, done"), "Team ?, done");
  assert.equal(unprintable({ a: ["fine ≥ 60", { b: "中文" }] }), true);
  assert.equal(unprintable({ a: ["fine ≥ 60"], n: 4, z: null }), false);
});

test("every character called printable is in one of the shipped fonts, in both weights", () => {
  for (const weight of ["Regular", "Bold"]) {
    const [latin, arabic] = ["Manrope", "NotoSansArabic"].map((f) =>
      fontkit.create(readFileSync(new URL(`../../../../public/fonts/pdf/${f}-${weight}.ttf`, import.meta.url))),
    );
    const missing = [];
    for (let c = 0x20; c < 0xfffe; c++) {
      if (c >= 0xd800 && c <= 0xdfff) continue;
      const char = String.fromCodePoint(c);
      const p = pdfText(char);
      if (p !== char) continue;
      if (!latin.hasGlyphForCodePoint(c) && !arabic.hasGlyphForCodePoint(c)) missing.push(c.toString(16));
    }
    assert.deepEqual(missing, []);
  }
});
