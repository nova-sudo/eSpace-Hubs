/**
 * The PDF's fonts, served from `public/fonts/pdf` (open licence, see the OFL
 * files there). react-pdf can't use variable fonts, so these are fixed regular
 * and bold cuts of the Google Fonts originals, made with
 * `hb-subset --unicodes='*' --variations=wght=400` (and 700). The Arabic one is
 * also cut with `--layout-features=mark,mkmk,kern --drop-tables+=GSUB`, because
 * `pdf-arabic.js` joins the letters and react-pdf crashes when the font does.
 * Each file has its own internal name: with one shared name, viewers draw the
 * regular text in bold.
 */

export const PDF_FONTS = ["Manrope", "Noto Sans Arabic"];

const files = { Manrope: "Manrope", "Noto Sans Arabic": "NotoSansArabic" };

/**
 * Call before every export, with react-pdf's `Font`. Writing a PDF leaves some letters in the loaded
 * font without their text, and the next export would crash on them.
 */
export function registerPdfFonts(Font, base = "/fonts/pdf") {
  const loaded = Font.getRegisteredFonts();
  for (const family of PDF_FONTS) {
    delete loaded[family];
    Font.register({
      family,
      fonts: [
        { src: `${base}/${files[family]}-Regular.ttf`, fontWeight: 400 },
        { src: `${base}/${files[family]}-Bold.ttf`, fontWeight: 700 },
      ],
    });
  }
}
