/**
 * Evidence PDF document (@react-pdf/renderer).
 *
 * A first-class, headless PDF: no browser print dialog, reproducible output.
 * Drawn from the same payload as the preview, the .md and the packet.
 *
 * This is a LIGHT "paper" document regardless of the app's on-screen theme:
 * white ground, dark ink. react-pdf has no CSS variables or Tailwind, so
 * literal light values here are the sanctioned exception to the token rule
 * (the PDF is rendered off-DOM). Fonts are our own files (`pdf-fonts.js`);
 * every string goes through `T`, which spells out what they can't print and
 * hands Arabic to `ArabicText`.
 *
 * Every text style carries its own lineHeight. One set on the page is worked
 * out from the page's own font size and inherited as fixed points, which is
 * how a 22pt title came to sit on the line below it.
 */

import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import {
  TIER_SHORT,
  dayLabel,
  displayedTier,
  documentTitle,
  goalCountLine,
  readPayload,
} from "@/features/review-packet";
import { PDF_FONTS } from "./pdf-fonts";
import { hasArabic, layoutLine } from "./pdf-arabic";
import { pdfText } from "./pdf-text";

const INK = "#0b0b0e";
const MUTED = "#5c5c63";
const LINE = "#e2e0d8";

const s = StyleSheet.create({
  page: {
    backgroundColor: "#ffffff",
    color: INK,
    paddingTop: 48,
    paddingBottom: 64,
    paddingHorizontal: 48,
    fontFamily: PDF_FONTS,
    fontSize: 10,
  },
  title: { fontSize: 22, lineHeight: 1.25, fontWeight: 700, letterSpacing: -0.3 },
  sub: { fontSize: 10, lineHeight: 1.4, color: MUTED, marginTop: 4 },
  rule: { borderBottomWidth: 1, borderBottomColor: LINE, marginTop: 14, marginBottom: 4 },
  section: { fontSize: 13, lineHeight: 1.3, fontWeight: 700, marginTop: 18, marginBottom: 6 },
  para: { fontSize: 10.5, lineHeight: 1.55 },
  objective: { fontSize: 11.5, lineHeight: 1.35, fontWeight: 700, marginTop: 14, paddingBottom: 4, borderBottomWidth: 1, borderBottomColor: LINE },
  note: { fontSize: 9, lineHeight: 1.4, color: MUTED, marginTop: 3 },
  goal: { fontSize: 10.5, lineHeight: 1.35, fontWeight: 700, marginTop: 10 },
  fact: { fontSize: 9, lineHeight: 1.45, marginTop: 1.5 },
  factLabel: { color: MUTED },
  evidence: { flexDirection: "row", marginTop: 2.5, paddingLeft: 8 },
  evidenceDate: { fontSize: 8.5, lineHeight: 1.4, color: MUTED, width: 40 },
  evidenceText: { flex: 1, fontSize: 8.5, lineHeight: 1.4 },
  proof: { marginTop: 5 },
  footer: {
    position: "absolute",
    bottom: 28,
    left: 48,
    right: 48,
    borderTopWidth: 1,
    borderTopColor: LINE,
    paddingTop: 8,
    flexDirection: "row",
    justifyContent: "space-between",
  },
  // No lineHeight here: react-pdf drops the whole footer when a `render` text has one.
  footerText: { fontSize: 8, color: MUTED },
});

/** Text that only holds characters the fonts have. */
function T({ children, style, ...rest }) {
  const parts = (Array.isArray(children) ? children : [children]).map((c) => (typeof c === "string" ? pdfText(c) : c));
  const text = parts.every((c) => typeof c === "string") ? parts.join("") : "";
  if (hasArabic(text)) return <ArabicText text={text} style={style} {...rest} />;
  return <Text {...rest} style={style}>{parts}</Text>;
}

// What belongs to the box around the words, not to each word.
const BOX = ["marginTop", "marginBottom", "paddingBottom", "borderBottomWidth", "borderBottomColor", "width", "flex"];

function splitStyle(style) {
  const box = {};
  const type = {};
  for (const [k, v] of Object.entries(style ?? {})) (BOX.includes(k) ? box : type)[k] = v;
  return [box, type];
}

/** Text with Arabic in it, drawn piece by piece (see `pdf-arabic.js`). */
function ArabicText({ text, style, ...rest }) {
  const [box, type] = splitStyle(style);
  return (
    <View {...rest} style={box}>
      {text.split("\n").map((line, i) => {
        const { rtl, items } = layoutLine(line);
        return <Pieces key={i} rtl={rtl} items={items} type={type} />;
      })}
    </View>
  );
}

// How much lower Noto Sans Arabic's baseline is than Manrope's, per point of size.
const ARABIC_DROP = 1.374 - 1.066;

function Pieces({ rtl, items, type, style }) {
  const space = (type.fontSize ?? 10) * 0.27;
  // Noto's baseline sits lower than Manrope's, so Latin words come down to it.
  const word = (arabic) => [
    type,
    { letterSpacing: 0 },
    arabic ? { fontFamily: PDF_FONTS[1] } : { paddingTop: ARABIC_DROP * (type.fontSize ?? 10) },
  ];
  const gap = (on, right) => (on ? { [right ? "marginRight" : "marginLeft"]: space } : null);
  return (
    <View style={[{ flexDirection: rtl ? "row-reverse" : "row", flexWrap: "wrap" }, style]}>
      {items.map((it, i) =>
        it.items ? (
          <Pieces key={i} {...it} type={type} style={gap(it.space, !rtl)} />
        ) : (
          <Text key={i} style={[...word(it.arabic), gap(it.space, !rtl)]}>
            {it.text}
          </Text>
        ),
      )}
    </View>
  );
}

/** A heading that never sits alone at the foot of a page. */
const Heading = ({ children }) => (
  <T style={s.section} minPresenceAhead={48}>
    {children}
  </T>
);

function Fact({ label, children }) {
  if (!children) return null;
  const text = pdfText(children);
  if (hasArabic(text)) {
    const [box, type] = splitStyle(s.fact);
    return (
      <View style={[box, { flexDirection: "row" }]}>
        <Text style={[type, s.factLabel, { paddingTop: ARABIC_DROP * type.fontSize }]}>{label}  </Text>
        <ArabicText text={text} style={{ ...type, flex: 1 }} />
      </View>
    );
  }
  return (
    <Text style={s.fact}>
      <Text style={s.factLabel}>{label}  </Text>
      {text}
    </Text>
  );
}

// The head of a goal stays in one piece; its reasoning, notes and evidence flow
// across pages, since a block taller than a page would be clipped.
function Goal({ g }) {
  const tier = displayedTier(g);
  const result = g.targetResult;
  return (
    <View>
      <View wrap={false} minPresenceAhead={24}>
        <T style={s.goal}>{g.title || "(untitled goal)"}</T>
        <Fact label="Reading">{g.reading == null || g.reading === "" ? "No reading" : String(g.reading)}</Fact>
        <Fact label="Target">{g.target == null ? null : String(g.target)}</Fact>
        <Fact label="Against the target">{result ? [result.label, result.line].filter(Boolean).join(" · ") : null}</Fact>
        <Fact label="Status">{[g.statusLabel, g.statusReason].filter(Boolean).join(" · ")}</Fact>
        <Fact label="Level">{tier ? (TIER_SHORT[tier] ?? tier) : null}</Fact>
      </View>
      <Fact label="Assessment">
        {g.verdict?.reasoning ? `${g.verdict.reasoning}${g.verdict.lowConfidence ? " (low confidence)" : ""}` : null}
      </Fact>
      <Fact label="Manager note">{g.managerVerdict?.note}</Fact>
      {g.evidence.map((e, i) => (
        <View key={i} style={s.evidence}>
          <T style={hasArabic(e.text) ? [s.evidenceDate, { paddingTop: ARABIC_DROP * s.evidenceDate.fontSize }] : s.evidenceDate}>{dayLabel(e.at)}</T>
          <T style={s.evidenceText}>{e.text || e.link || ""}</T>
        </View>
      ))}
    </View>
  );
}

export function EvidencePdfDocument({ payload: raw, at }) {
  const { submitter = {}, range = {}, summary, objectives, untracked, starred } = readPayload(raw);
  const title = documentTitle(submitter.displayName, submitter.level);
  const day = dayLabel(at ?? new Date(), true);

  return (
    <Document title={title}>
      <Page size="A4" style={s.page}>
        <T style={s.title}>{title}</T>
        <T style={s.sub}>{[submitter.department, range.label].filter(Boolean).join(" · ")}</T>
        <View style={s.rule} />

        {summary ? (
          <View>
            <Heading>Summary</Heading>
            <T style={s.para}>{summary}</T>
          </View>
        ) : null}

        {objectives.length ? (
          <View>
            <Heading>{`Performance goals · ${goalCountLine({ objectives })}`}</Heading>
            {objectives.map((o) => (
              <View key={o.id}>
                <T style={s.objective} minPresenceAhead={60}>
                  {`${o.title || "(untitled objective)"}${o.weight > 0 ? `  (${o.weight}% weight)` : ""}`}
                </T>
                {o.reading ? <T style={s.note}>{o.reading}</T> : null}
                {o.goals.length ? (
                  o.goals.map((g) => <Goal key={g.id} g={g} />)
                ) : (
                  <T style={s.note}>No goals with a tracker under this objective yet.</T>
                )}
              </View>
            ))}
          </View>
        ) : null}

        {untracked.length ? (
          <View>
            <Heading>{`Not yet tracked (${untracked.length})`}</Heading>
            <T style={s.note}>No tracker yet, so these goals aren&apos;t in any number above.</T>
            {untracked.map((g) => (
              <T key={g.id} style={s.fact}>{`•  ${g.title || "(untitled goal)"}`}</T>
            ))}
          </View>
        ) : null}

        {starred.length ? (
          <View>
            <Heading>Starred proof</Heading>
            {starred.map((it, i) => (
              <View key={i} style={s.proof}>
                <T style={s.para}>{[it.ref, it.title || "(untitled)", it.date].filter(Boolean).join(" · ")}</T>
                {it.impact ? <T style={s.note}>{it.impact}</T> : null}
              </View>
            ))}
          </View>
        ) : null}

        <View style={s.footer} fixed>
          <T style={s.footerText}>{`eSpace Hubs · ${day} · Source: your logged goal evidence`}</T>
          <Text style={s.footerText} render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}
