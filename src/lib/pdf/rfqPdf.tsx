import { todayMuscat } from "@/lib/time";
import { Document, StyleSheet, Text, View } from "@react-pdf/renderer";
import type { ProductRow, ProductVendorRow } from "@/lib/procurement";
import { formatDateOnly } from "@/lib/procurementDisplay";
import { PDF_MUTED, PDF_TEXT } from "@/lib/pdf/theme";
import { renderPdfSafely } from "@/lib/pdf/fonts";
import { LabeledValue, Letterhead, PdfPage, externalStamp } from "@/lib/pdf/primitives";

const styles = StyleSheet.create({
  page: { fontSize: 10, color: PDF_TEXT },
  detailsRow: { flexDirection: "row", justifyContent: "space-between", marginBottom: 16 },
  description: { fontSize: 10, color: PDF_TEXT, marginTop: 12, lineHeight: 1.4 },
  note: { fontSize: 9, color: PDF_MUTED, marginTop: 24 },
});

// v2 Procurement workflow Phase 2's RFQ — a formal document attached to
// the outbound RFQ email (rfqEmail() in procurementEmailTemplates.ts).
// Asks for a quote, so deliberately has no price/total on it.
// Goes to the vendor, so the footer shows when it was made but no staff
// name (internal PDFs only show who, 2026-11-24).
export function RfqDocument({ product, vendor, at }: { product: ProductRow; vendor: ProductVendorRow; at: Date }) {
  return (
    <Document>
      <PdfPage size="A4" style={styles.page} stamp={externalStamp(at)}>
        <Letterhead title="Request for Quotation" subtitle={`For: ${vendor.name}`} />

        <View style={styles.detailsRow}>
          <View>
            <LabeledValue label="Item" value={product.name} />
            <LabeledValue label="Quantity needed" value={`${product.quantity_needed} ${product.quantity_unit}`} />
          </View>
          <View>
            {product.required_by ? <LabeledValue label="Needed by" value={formatDateOnly(product.required_by)} /> : null}
            <LabeledValue label="Date" value={formatDateOnly(todayMuscat())} />
          </View>
        </View>

        {product.description ? <Text style={styles.description}>{product.description}</Text> : null}

        <Text style={styles.note}>
          Please reply with your quotation, including pricing, payment terms, delivery period, and warranty.
        </Text>
      </PdfPage>
    </Document>
  );
}

export async function renderRfqPdf(product: ProductRow, vendor: ProductVendorRow, at = new Date()): Promise<Buffer> {
  return renderPdfSafely(() => <RfqDocument product={product} vendor={vendor} at={at} />);
}
