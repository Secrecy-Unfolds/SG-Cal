import { Document, StyleSheet, Text, View } from "@react-pdf/renderer";
import type { CustomerRow } from "@/lib/customers";
import type { CrmQuoteItemRow, CrmQuoteRow } from "@/lib/crmQuotes";
import { formatMoney } from "@/lib/procurementDisplay";
import { quoteTotals } from "@/lib/crmDisplay";
import { PDF_MUTED, PDF_TEXT } from "@/lib/pdf/theme";
import { renderPdfSafely } from "@/lib/pdf/fonts";
import { ItemizedTable, LabeledValue, Letterhead, PdfPage, externalStamp } from "@/lib/pdf/primitives";

const styles = StyleSheet.create({
  page: { fontSize: 10, color: PDF_TEXT },
  detailsRow: { flexDirection: "row", justifyContent: "space-between", marginBottom: 16 },
  totalRow: { flexDirection: "row", justifyContent: "flex-end", marginTop: 8 },
  subRow: { flexDirection: "row", justifyContent: "flex-end", marginTop: 4 },
  subLabel: { fontSize: 10, color: PDF_MUTED, marginRight: 12 },
  subValue: { fontSize: 10 },
  totalLabel: { fontSize: 11, fontWeight: 700, marginRight: 12 },
  totalValue: { fontSize: 12, fontWeight: 700 },
  sectionLabel: { fontSize: 9, color: PDF_MUTED, marginTop: 18, marginBottom: 3, textTransform: "uppercase" },
  body: { fontSize: 10, lineHeight: 1.4 },
});

const VAT_CELL: Record<string, string> = { zero_rated: "0% (zero-rated)", exempt: "Exempt", out_of_scope: "Outside scope" };

// A quotation for the customer (0.5.117, Customer Relations item 5). Goes to
// the customer, so the footer shows when it was made but no staff name.
export function QuoteDocument({
  quote,
  items,
  customer,
  opportunityName,
  at,
  companyVatin = "",
}: {
  quote: CrmQuoteRow;
  items: CrmQuoteItemRow[];
  customer: CustomerRow;
  opportunityName: string;
  at: Date;
  companyVatin?: string;
}) {
  const cur = quote.currency;
  const totals = quoteTotals(
    items.map((i) => ({
      quantity: Number(i.quantity),
      unitPrice: Number(i.unit_price),
      discountPct: Number(i.discount_pct),
      vatType: i.vat_type,
    })),
    cur
  );
  const hasDiscount = items.some((i) => Number(i.discount_pct) > 0);
  const vatCell = (i: CrmQuoteItemRow) =>
    Number(i.vat_amount) > 0 ? `${formatMoney(i.vat_amount, cur)} (${Number(i.vat_rate)}%)` : VAT_CELL[i.vat_type] ?? "—";

  return (
    <Document>
      <PdfPage size="A4" style={styles.page} stamp={externalStamp(at)}>
        <Letterhead title="Quotation" subtitle={quote.quote_number} />
        {companyVatin ? <LabeledValue label="Our VATIN" value={companyVatin} /> : null}

        <View style={styles.detailsRow}>
          <View>
            <LabeledValue label="To" value={customer.name} />
            {customer.address ? <LabeledValue label="Address" value={customer.address} /> : null}
            {customer.vatin ? <LabeledValue label="Customer VATIN" value={customer.vatin} /> : null}
            {customer.email ? <LabeledValue label="Email" value={customer.email} /> : null}
          </View>
          <View>
            <LabeledValue label="Date" value={quote.quote_date} />
            {quote.valid_until ? <LabeledValue label="Valid until" value={quote.valid_until} /> : null}
            <LabeledValue label="Subject" value={opportunityName} />
            <LabeledValue label="Currency" value={cur} />
          </View>
        </View>

        <ItemizedTable
          columns={
            hasDiscount
              ? [
                  { header: "Description", width: "28%" },
                  { header: "Qty", width: "8%", align: "right" },
                  { header: "Unit price", width: "15%", align: "right" },
                  { header: "Discount", width: "12%", align: "right" },
                  { header: "Amount", width: "16%", align: "right" },
                  { header: "VAT", width: "21%", align: "right" },
                ]
              : [
                  { header: "Description", width: "36%" },
                  { header: "Qty", width: "9%", align: "right" },
                  { header: "Unit price", width: "17%", align: "right" },
                  { header: "Amount", width: "17%", align: "right" },
                  { header: "VAT", width: "21%", align: "right" },
                ]
          }
          rows={items.map((i) =>
            hasDiscount
              ? [
                  i.description,
                  String(Number(i.quantity)),
                  formatMoney(i.unit_price, cur),
                  Number(i.discount_pct) > 0 ? `${Number(i.discount_pct)}%` : "—",
                  formatMoney(i.line_amount, cur),
                  vatCell(i),
                ]
              : [i.description, String(Number(i.quantity)), formatMoney(i.unit_price, cur), formatMoney(i.line_amount, cur), vatCell(i)]
          )}
        />

        {hasDiscount ? (
          <>
            <View style={styles.subRow}>
              <Text style={styles.subLabel}>Before discount</Text>
              <Text style={styles.subValue}>{formatMoney(totals.gross, cur)}</Text>
            </View>
            <View style={styles.subRow}>
              <Text style={styles.subLabel}>Discount</Text>
              <Text style={styles.subValue}>-{formatMoney(totals.discount, cur)}</Text>
            </View>
          </>
        ) : null}
        <View style={styles.subRow}>
          <Text style={styles.subLabel}>Subtotal (before VAT)</Text>
          <Text style={styles.subValue}>{formatMoney(totals.subtotal, cur)}</Text>
        </View>
        <View style={styles.subRow}>
          <Text style={styles.subLabel}>VAT</Text>
          <Text style={styles.subValue}>{formatMoney(totals.vat, cur)}</Text>
        </View>
        <View style={styles.totalRow}>
          <Text style={styles.totalLabel}>Total</Text>
          <Text style={styles.totalValue}>{formatMoney(totals.total, cur)}</Text>
        </View>

        {quote.terms ? (
          <>
            <Text style={styles.sectionLabel}>Terms</Text>
            <Text style={styles.body}>{quote.terms}</Text>
          </>
        ) : null}
        {quote.notes ? (
          <>
            <Text style={styles.sectionLabel}>Notes</Text>
            <Text style={styles.body}>{quote.notes}</Text>
          </>
        ) : null}
      </PdfPage>
    </Document>
  );
}

// Plain-.ts-callable, so the route needn't be .tsx.
export async function renderQuotePdf(
  quote: CrmQuoteRow,
  items: CrmQuoteItemRow[],
  customer: CustomerRow,
  opportunityName: string,
  at = new Date(),
  companyVatin = ""
): Promise<Buffer> {
  return renderPdfSafely(() => (
    <QuoteDocument quote={quote} items={items} customer={customer} opportunityName={opportunityName} at={at} companyVatin={companyVatin} />
  ));
}
