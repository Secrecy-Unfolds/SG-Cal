import { Document, StyleSheet, Text, View } from "@react-pdf/renderer";
import { PDF_MUTED, PDF_TEXT, brandName } from "@/lib/pdf/theme";
import { arabicFontState, renderPdfSafely } from "@/lib/pdf/fonts";
import { LabeledValue, Letterhead, PdfPage, type PdfStamp } from "@/lib/pdf/primitives";

// Settings → PDF font → "Download test PDF" (0.5.19, step 6 of "The Arabic
// PDF font must never break a PDF"): one page drawn exactly like every other
// PDF (PdfPage + renderPdfSafely), with Arabic sample lines, so after a
// deploy a Super Admin can see in one click whether Arabic prints on the
// live server, without needing real data that has an Arabic name in it.

const styles = StyleSheet.create({
  page: { fontSize: 11, color: PDF_TEXT },
  row: { marginBottom: 12 },
  sample: { fontSize: 14, marginBottom: 6 },
  sampleBold: { fontSize: 14, fontWeight: 700, marginBottom: 6 },
  note: { fontSize: 9, color: PDF_MUTED, marginTop: 16, lineHeight: 1.4 },
});

// Who ran the check and when is in the footer, as on every PDF.
function FontTestDocument({ stamp }: { stamp: PdfStamp }) {
  const state = arabicFontState();
  return (
    <Document title="PDF font test" author={brandName()}>
      <PdfPage size="A4" style={styles.page} stamp={stamp}>
        <Letterhead title="PDF font test" subtitle="Arabic text on this server" />
        <View style={styles.row}>
          <LabeledValue
            label="Arabic font on this server"
            value={state.on ? "On: IBM Plex Sans Arabic" : `Off: ${state.reason ?? "unknown reason"}`}
          />
        </View>
        <Text style={styles.sample}>شركة الواحة العربية الحديثة — أحمد بن سالم البلوشي</Text>
        <Text style={styles.sampleBold}>مسقط، سلطنة عمان (bold)</Text>
        <Text style={styles.sample}>Mixed: Fatma Al Harthy (فاطمة الحارثية), 1,250.500 OMR</Text>
        <Text style={styles.note}>
          If the font is on, the lines above show joined Arabic letters with their dots in place. If it is off, the
          Arabic parts are blank and the rest of every PDF still prints normally.
        </Text>
      </PdfPage>
    </Document>
  );
}

export async function renderFontTestPdf(stamp: PdfStamp): Promise<Buffer> {
  return renderPdfSafely(() => <FontTestDocument stamp={stamp} />);
}
