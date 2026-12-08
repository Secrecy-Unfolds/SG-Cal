import { Circle, Image, Line, StyleSheet, Svg, Text, View } from "@react-pdf/renderer";
import type { ReportProfile, ReportTimeline, ReportTone } from "@/lib/reports/types";
import { PDF_HUD, PDF_HUD_INK, PDF_MONO, PDF_MUTED, PDF_TEXT } from "@/lib/pdf/theme";

// One person's profile pages in a report PDF (Employee profile). Drawn from a
// ReportProfile section (lib/reports/types.ts).
//
// 0.5.32 (asked for 2026-11-24): a light look with a KPI bar chart and
// career and salary timelines.
// 0.5.51 (asked for 2026-12-01: the gradient "is not getting along with the
// logo ... make it techy; and keep the theme same as the erp (but in white
// mode)"): the colour glows are gone. Instead, the app's HUD language in its
// light-mode green: a "// EMPLOYEE PROFILE" strip in monospace like the
// app's labels, solid white panels with bracket corners (HudFrame), faint
// radar rings around the photo (RadarBackground), squared chips and markers.
// 0.5.52 (asked for 2026-12-01: "use glass morphism in components; use color
// of theme a bit more"): the panels are glass again, over the HUD backdrop
// (lib/pdf/primitives.tsx's PdfHudBackdrop: dot grid, radar, circuit lines)
// rather than colour glows. See-through, a touch of the theme green, a green
// edge and a bright sheen along the top. Each card has a green-tinted header
// with its number, the labels and the job title are green, and the card
// titles are spaced less so the PDF's text copies as words.

const GLASS = "rgba(248,252,250,0.74)";
const GLASS_LINE = "rgba(8,122,64,0.22)";
const GLASS_SHEEN = "rgba(255,255,255,0.95)";
const HEAD_TINT = "rgba(8,122,64,0.075)";
const PANEL_LINE = GLASS_LINE;
const SOFT = "#5b6b7d";
const ROW_RULE = "rgba(8,122,64,0.10)";
const HUD_FAINT = "rgba(8,122,64,0.08)";

const TONES: Record<ReportTone, { text: string; bg: string; bar: string }> = {
  ok: { text: "#0b7a43", bg: "#e3f5ea", bar: "#16a34a" },
  warn: { text: "#9a5b00", bg: "#fff1d6", bar: "#f59e0b" },
  bad: { text: "#b42318", bg: "#fde7e5", bar: "#dc2626" },
  muted: { text: "#4b5563", bg: "#eef0f3", bar: "#9ca3af" },
};

const PHOTO = 96;
const CHART_HEIGHT = 96;

const panel = {
  position: "relative" as const,
  backgroundColor: GLASS,
  borderWidth: 0.75,
  borderColor: GLASS_LINE,
  borderRadius: 4,
};

const HERO_HEIGHT = 136;

const styles = StyleSheet.create({
  stage: { position: "relative" },

  strip: { flexDirection: "row", alignItems: "center", marginBottom: 7 },
  stripTag: { fontFamily: PDF_MONO, fontWeight: 700, fontSize: 7.5, color: PDF_HUD, letterSpacing: 0.6 },
  stripRule: { flex: 1, marginHorizontal: 8, borderBottomWidth: 0.6, borderBottomColor: PANEL_LINE, borderStyle: "dashed", height: 4 },
  stripRuleMark: { position: "absolute", left: 0, bottom: -0.9, width: 26, height: 1.6, backgroundColor: PDF_HUD },
  stripRight: { fontFamily: PDF_MONO, fontSize: 7, color: PDF_MUTED, letterSpacing: 0.4 },

  hero: {
    ...panel,
    flexDirection: "row",
    alignItems: "center",
    minHeight: HERO_HEIGHT,
    paddingVertical: 16,
    paddingHorizontal: 18,
    marginBottom: 10,
    overflow: "hidden",
  },
  rings: { position: "absolute", top: 0, left: 0, width: 260, height: HERO_HEIGHT },
  photoFrame: {
    width: PHOTO + 8,
    height: PHOTO + 8,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  photoBox: {
    width: PHOTO,
    height: PHOTO,
    borderWidth: 0.75,
    borderColor: GLASS_LINE,
    backgroundColor: "#ffffff",
  },
  photo: { position: "absolute", top: 0, left: 0, width: PHOTO, height: PHOTO, objectFit: "cover" },
  initials: { width: PHOTO, height: PHOTO, backgroundColor: "#e6f2ec", alignItems: "center", justifyContent: "center" },
  initialsText: { fontSize: 30, fontWeight: 700, color: PDF_HUD_INK, letterSpacing: 1 },
  identity: { flex: 1, marginLeft: 18 },
  eyebrow: { fontFamily: PDF_MONO, fontWeight: 700, fontSize: 7, color: PDF_HUD, letterSpacing: 0.6, marginBottom: 5 },
  name: { fontSize: 21, fontWeight: 700, color: PDF_HUD_INK },
  headline: { fontSize: 10, color: PDF_HUD, marginTop: 2 },
  chips: { flexDirection: "row", flexWrap: "wrap", marginTop: 8 },
  chip: {
    fontSize: 7.5,
    color: PDF_HUD,
    backgroundColor: HUD_FAINT,
    borderWidth: 0.6,
    borderColor: "rgba(8,122,64,0.35)",
    borderRadius: 1.5,
    paddingVertical: 2.5,
    paddingHorizontal: 6,
    marginRight: 5,
    marginBottom: 4,
  },
  meta: { width: 126, borderLeftWidth: 0.75, borderLeftColor: PANEL_LINE, paddingLeft: 12, marginLeft: 10 },
  metaItem: { marginBottom: 5 },
  metaLabel: { fontFamily: PDF_MONO, fontWeight: 700, fontSize: 6.5, color: PDF_HUD, letterSpacing: 0.3 },
  metaValue: { fontSize: 8.5, color: PDF_TEXT, marginTop: 1.5 },

  corner: { position: "absolute", width: 9, height: 9, borderColor: PDF_HUD },
  cornerSmall: { position: "absolute", width: 6, height: 6, borderColor: PDF_HUD },
  sheen: { position: "absolute", top: 0.6, left: 8, right: 8, height: 0.9, backgroundColor: GLASS_SHEEN },

  stats: { flexDirection: "row", marginBottom: 10 },
  stat: { ...panel, flex: 1, borderLeftWidth: 2.5, paddingVertical: 8, paddingHorizontal: 10 },
  statLabel: { fontFamily: PDF_MONO, fontWeight: 700, fontSize: 6.5, color: PDF_HUD, letterSpacing: 0.3, textTransform: "uppercase" },
  statValue: { fontSize: 14, fontWeight: 700, color: PDF_HUD_INK, marginTop: 3 },
  statNote: { fontSize: 7.5, color: PDF_MUTED, marginTop: 2 },

  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between" },
  card: { ...panel, width: "49%", paddingTop: 0, paddingBottom: 6, paddingHorizontal: 10, marginBottom: 8 },
  wide: { ...panel, width: "100%", paddingTop: 0, paddingBottom: 7, paddingHorizontal: 12, marginBottom: 8 },
  // The header band runs edge to edge: it undoes the card's side padding.
  cardHead: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: HEAD_TINT,
    borderBottomWidth: 0.6,
    borderBottomColor: GLASS_LINE,
    borderTopLeftRadius: 4,
    borderTopRightRadius: 4,
    paddingVertical: 5,
    marginBottom: 4,
  },
  cardSlash: { fontFamily: PDF_MONO, fontWeight: 700, fontSize: 7.5, color: PDF_HUD, marginRight: 4 },
  cardTitle: { fontSize: 7.5, fontWeight: 700, color: PDF_HUD_INK, letterSpacing: 0.4, textTransform: "uppercase" },
  cardIndex: { fontFamily: PDF_MONO, fontWeight: 700, fontSize: 7, color: PDF_HUD, marginLeft: "auto" },
  cardNote: { fontSize: 6.5, color: PDF_HUD, marginLeft: "auto" },
  footnote: { fontSize: 6.5, color: PDF_MUTED, marginTop: 2 },
  row: { flexDirection: "row", alignItems: "center", borderBottomWidth: 0.5, borderBottomColor: ROW_RULE, paddingVertical: 3 },
  rowLast: { borderBottomWidth: 0 },
  rowLabel: { width: "40%", fontSize: 7.5, color: PDF_MUTED, paddingRight: 6 },
  rowValue: { flex: 1, flexDirection: "row", alignItems: "center", flexWrap: "wrap" },
  rowText: { fontSize: 8.5, color: PDF_TEXT, marginRight: 5 },
  // One long unbroken value (an email, a link): a size smaller, so it fits
  // its column on one line.
  rowTextLong: { fontSize: 7.5 },
  tag: { fontSize: 6.5, fontWeight: 700, borderRadius: 6, paddingVertical: 1.5, paddingHorizontal: 5 },

  chart: { flexDirection: "row", height: CHART_HEIGHT + 30, marginTop: 4 },
  axis: { width: 16, height: CHART_HEIGHT, justifyContent: "space-between", alignItems: "flex-end", paddingRight: 4 },
  axisText: { fontSize: 6, color: PDF_MUTED },
  plot: { flex: 1, position: "relative" },
  gridLine: { position: "absolute", left: 0, right: 0, borderTopWidth: 0.5, borderTopColor: ROW_RULE },
  bars: { position: "absolute", top: 0, left: 0, right: 0, height: CHART_HEIGHT + 30, flexDirection: "row" },
  barCol: { flex: 1, alignItems: "center" },
  barSlot: { height: CHART_HEIGHT, width: "100%", justifyContent: "flex-end", alignItems: "center" },
  bar: { width: "46%", maxWidth: 34, borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  barValue: { fontSize: 7, fontWeight: 700, color: PDF_HUD_INK, marginBottom: 2 },
  barLabel: { fontSize: 6.5, color: SOFT, marginTop: 4, textAlign: "center", maxWidth: 70 },
  barGoals: { fontSize: 5.5, color: PDF_MUTED, textAlign: "center" },
  empty: { fontSize: 8, color: PDF_MUTED, marginTop: 4 },

  tlEntry: { flexDirection: "row", marginBottom: 6 },
  tlDate: { width: 62, fontSize: 7, color: PDF_MUTED, paddingTop: 1 },
  tlRail: { width: 12, alignItems: "center" },
  tlDot: { width: 6, height: 6, backgroundColor: PDF_HUD, borderWidth: 1.5, borderColor: "#ffffff", marginTop: 2 },
  tlLine: { width: 1, flexGrow: 1, backgroundColor: "rgba(8,122,64,0.3)", marginTop: 1 },
  tlBody: { flex: 1, paddingLeft: 4 },
  tlLabel: { fontSize: 8.5, fontWeight: 700, color: PDF_TEXT },
  tlDetail: { fontSize: 7.5, color: SOFT, marginTop: 1 },
});

// HudFrame's bracket corners (components/hud/HudFrame.tsx): an L in the
// app's green at each corner of a panel, just over its edge.
function Corners({ small = false, only }: { small?: boolean; only?: ("tl" | "tr" | "bl" | "br")[] }) {
  const base = small ? styles.cornerSmall : styles.corner;
  const w = small ? 1.1 : 1.5;
  const at = { tl: { top: -1, left: -1, borderTopWidth: w, borderLeftWidth: w }, tr: { top: -1, right: -1, borderTopWidth: w, borderRightWidth: w }, bl: { bottom: -1, left: -1, borderBottomWidth: w, borderLeftWidth: w }, br: { bottom: -1, right: -1, borderBottomWidth: w, borderRightWidth: w } } as const;
  return (
    <>
      {(only ?? (["tl", "tr", "bl", "br"] as const)).map((c) => (
        <View key={c} style={[base, at[c]]} fixed={false} />
      ))}
    </>
  );
}

// The radar from the app's background (RadarBackground): faint rings and a
// crosshair centred on the photo, inside the profile panel.
function RadarRings() {
  const cx = 18 + (PHOTO + 8) / 2;
  const cy = HERO_HEIGHT / 2;
  return (
    <Svg style={styles.rings} viewBox={`0 0 260 ${HERO_HEIGHT}`}>
      {[62, 88, 114, 140].map((r, i) => (
        <Circle key={r} cx={cx} cy={cy} r={r} fill="none" stroke={PDF_HUD} strokeOpacity={i === 0 ? 0.16 : 0.1} strokeWidth={0.6} />
      ))}
      {/* The crosshair stays inside the first ring's reach, clear of the name. */}
      <Line x1={cx} y1={0} x2={cx} y2={HERO_HEIGHT} stroke={PDF_HUD} strokeOpacity={0.1} strokeWidth={0.5} />
      <Line x1={0} y1={cy} x2={cx + 62} y2={cy} stroke={PDF_HUD} strokeOpacity={0.1} strokeWidth={0.5} />
    </Svg>
  );
}

// The strip above the profile: "// EMPLOYEE PROFILE", a dashed rule with a
// green lead-in, and where it comes from.
function HudStrip() {
  return (
    <View style={styles.strip}>
      <Text style={styles.stripTag}>{"// EMPLOYEE PROFILE"}</Text>
      <View style={styles.stripRule}>
        <View style={styles.stripRuleMark} />
      </View>
      <Text style={styles.stripRight}>SG-ERP · HR RECORD</Text>
    </View>
  );
}

// The initials are always drawn, and the photo on top of them: if a photo
// can't be drawn (react-pdf leaves out an image it can't read, without an
// error), the initials show instead of an empty frame.
function Avatar({ section }: { section: ReportProfile }) {
  return (
    <View style={styles.photoFrame}>
      <View style={styles.photoBox}>
        <View style={styles.initials}>
          <Text style={styles.initialsText}>{section.initials}</Text>
        </View>
        {section.photo ? (
          // eslint-disable-next-line jsx-a11y/alt-text -- react-pdf's Image has no alt; a PDF image isn't an <img>
          <Image src={section.photo} style={styles.photo} />
        ) : null}
      </View>
      <Corners small />
    </View>
  );
}

// The bright line along a glass panel's top edge.
function Sheen() {
  return <View style={styles.sheen} />;
}

// A card's header band: "// TITLE", then its note or its number ("03").
// `inset` is the card's side padding, which the band runs over.
function CardHead({ title, note, index, inset }: { title: string; note?: string; index?: number; inset: number }) {
  return (
    <View style={[styles.cardHead, { marginHorizontal: -inset, paddingHorizontal: inset }]}>
      <Text style={styles.cardSlash}>{"//"}</Text>
      <Text style={styles.cardTitle}>{title}</Text>
      {note ? (
        <Text style={styles.cardNote}>{note}</Text>
      ) : index !== undefined ? (
        <Text style={styles.cardIndex}>{String(index).padStart(2, "0")}</Text>
      ) : null}
    </View>
  );
}

// No space in it and long: an email or a link, drawn a size smaller.
const isLongToken = (value: string) => value.length > 26 && !/\s/.test(value);

function KpiChart({ kpi }: { kpi: NonNullable<ReportProfile["kpi"]> }) {
  return (
    <View style={styles.wide} wrap={false}>
      <Sheen />
      <Corners small only={["tl", "br"]} />
      <CardHead title="KPI scores" note={kpi.note} inset={12} />
      {kpi.points.length === 0 ? (
        <Text style={styles.empty}>No KPI goals have been set for this person yet.</Text>
      ) : (
        <View style={styles.chart}>
          <View style={styles.axis}>
            {[5, 4, 3, 2, 1, 0].map((n) => (
              <Text key={n} style={styles.axisText}>
                {n}
              </Text>
            ))}
          </View>
          <View style={styles.plot}>
            {[0, 1, 2, 3, 4, 5].map((n) => (
              <View key={n} style={[styles.gridLine, { top: (CHART_HEIGHT * n) / 5 }]} />
            ))}
            <View style={styles.bars}>
              {kpi.points.map((p, i) => {
                const tone: ReportTone = p.score === null ? "muted" : p.score >= 4 ? "ok" : p.score >= 3 ? "warn" : "bad";
                return (
                  <View key={i} style={styles.barCol}>
                    <View style={styles.barSlot}>
                      <Text style={styles.barValue}>{p.score === null ? "—" : p.score.toFixed(2)}</Text>
                      <View
                        style={[
                          styles.bar,
                          { height: p.score === null ? 2 : (CHART_HEIGHT - 12) * (p.score / 5), backgroundColor: TONES[tone].bar },
                        ]}
                      />
                    </View>
                    <Text style={styles.barLabel}>{p.label}</Text>
                    <Text style={styles.barGoals}>{p.goals === 1 ? "1 goal" : `${p.goals} goals`}</Text>
                  </View>
                );
              })}
            </View>
          </View>
        </View>
      )}
    </View>
  );
}

function Timeline({ timeline, width }: { timeline: ReportTimeline; width: string }) {
  return (
    <View style={[styles.wide, { width }]} wrap={false}>
      <Sheen />
      <Corners small only={["tl", "br"]} />
      <CardHead title={timeline.title} inset={12} />
      {timeline.entries.map((e, i) => (
        <View key={i} style={styles.tlEntry}>
          <Text style={styles.tlDate}>{e.date}</Text>
          <View style={styles.tlRail}>
            <View style={styles.tlDot} />
            {i < timeline.entries.length - 1 ? <View style={styles.tlLine} /> : null}
          </View>
          <View style={styles.tlBody}>
            <Text style={styles.tlLabel}>{e.label}</Text>
            {e.detail ? <Text style={styles.tlDetail}>{e.detail}</Text> : null}
            {e.tag ? (
              <View style={{ flexDirection: "row", marginTop: 2 }}>
                <Text style={[styles.tag, { color: TONES[e.tag.tone].text, backgroundColor: TONES[e.tag.tone].bg }]}>{e.tag.text}</Text>
              </View>
            ) : null}
          </View>
        </View>
      ))}
      {timeline.note ? <Text style={styles.footnote}>{timeline.note}</Text> : null}
    </View>
  );
}

export function ProfileSection({ section }: { section: ReportProfile }) {
  const history = section.history ?? [];
  return (
    <View>
      <View style={styles.stage}>
        <HudStrip />
        <View style={styles.hero} wrap={false}>
          <RadarRings />
          <Sheen />
          <Avatar section={section} />
          <View style={styles.identity}>
            <Text style={styles.eyebrow}>{"// IDENTITY"}</Text>
            <Text style={styles.name}>{section.name}</Text>
            {section.headline ? <Text style={styles.headline}>{section.headline}</Text> : null}
            {section.tags.length > 0 && (
              <View style={styles.chips}>
                {section.tags.map((t, i) => (
                  <Text key={i} style={styles.chip}>
                    {t}
                  </Text>
                ))}
              </View>
            )}
          </View>
          {section.meta.length > 0 && (
            <View style={styles.meta}>
              {section.meta.map((m, i) => (
                <View key={i} style={styles.metaItem}>
                  <Text style={styles.metaLabel}>{m.label.toUpperCase()}</Text>
                  <Text style={styles.metaValue}>{m.value || "—"}</Text>
                </View>
              ))}
            </View>
          )}
          <Corners />
        </View>

        {section.stats.length > 0 && (
          <View style={styles.stats} wrap={false}>
            {section.stats.map((s, i) => (
              <View key={i} style={[styles.stat, { borderLeftColor: TONES[s.tone ?? "ok"].bar, marginLeft: i === 0 ? 0 : 8 }]}>
                <Sheen />
                <Text style={styles.statLabel}>{s.label}</Text>
                <Text style={styles.statValue}>{s.value}</Text>
                {s.note ? <Text style={styles.statNote}>{s.note}</Text> : null}
              </View>
            ))}
          </View>
        )}
      </View>

      <View style={styles.grid}>
        {section.groups.map((g, gi) => (
          <View key={gi} style={styles.card} wrap={false}>
            <Sheen />
            <Corners small only={["tl", "br"]} />
            <CardHead title={g.title} index={gi + 1} inset={10} />
            {g.fields.map((f, fi) => (
              <View key={fi} style={fi === g.fields.length - 1 ? [styles.row, styles.rowLast] : styles.row}>
                <Text style={styles.rowLabel}>{f.label}</Text>
                <View style={styles.rowValue}>
                  <Text style={isLongToken(f.value) ? [styles.rowText, styles.rowTextLong] : styles.rowText}>{f.value || "—"}</Text>
                  {f.tag ? (
                    <Text style={[styles.tag, { color: TONES[f.tag.tone].text, backgroundColor: TONES[f.tag.tone].bg }]}>{f.tag.text}</Text>
                  ) : null}
                </View>
              </View>
            ))}
          </View>
        ))}
      </View>

      {section.kpi ? <KpiChart kpi={section.kpi} /> : null}

      {/* Career and salary history side by side, one row that never splits
          (0.5.53, asked for 2026-12-01): when the page has no room for
          both, both go to the next page together. */}
      {history.length > 0 && (
        <View style={[styles.grid, { flexWrap: "nowrap" }]} wrap={false}>
          {history.map((t, i) => (
            <Timeline key={i} timeline={t} width={history.length > 1 ? "49%" : "100%"} />
          ))}
        </View>
      )}
    </View>
  );
}
