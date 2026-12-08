import { Document, StyleSheet, Text, View } from "@react-pdf/renderer";
import type { CustomerRow } from "@/lib/customers";
import type { InvoiceLineItemRow, IssuedInvoiceRow } from "@/lib/invoices";
import { formatMoney } from "@/lib/procurementDisplay";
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
  note: { fontSize: 9, color: PDF_MUTED, marginTop: 24 },
});

// Goes to the customer, so the footer shows when it was made but no staff
// name (internal PDFs only show who, 2026-11-24).
export function InvoiceDocument({
  invoice,
  lineItems,
  customer,
  at,
  companyVatin = "",
}: {
  invoice: IssuedInvoiceRow;
  lineItems: InvoiceLineItemRow[];
  customer: CustomerRow;
  at: Date;
  // 0.5.75: SeaGuard's VATIN (Settings), for a tax invoice.
  companyVatin?: string;
}) {
  // 0.5.72 (A6 part 1): with VAT on any line, a VAT column and Subtotal /
  // VAT / Total; without, the layout of before.
  const vatOf = (li: InvoiceLineItemRow) => parseFloat(li.vat_amount ?? "0") || 0;
  const subtotal = lineItems.reduce((sum, li) => sum + parseFloat(li.line_amount), 0);
  const vat = lineItems.reduce((sum, li) => sum + vatOf(li), 0);
  // 0.5.73: a VAT column whenever a line has a VAT type in the return's
  // scope (a zero-rated invoice too); older lines are outside scope.
  const hasVat = vat > 0 || lineItems.some((li) => (li.vat_type ?? "out_of_scope") !== "out_of_scope");
  const vatCell = (li: InvoiceLineItemRow) =>
    vatOf(li) > 0
      ? `${formatMoney(vatOf(li), invoice.currency)} (${Number(li.vat_rate)}%)`
      : li.vat_type === "zero_rated"
        ? "0% (zero-rated)"
        : li.vat_type === "exempt"
          ? "Exempt"
          : "Outside scope";
  const total = subtotal + vat;

  return (
    <Document>
      <PdfPage size="A4" style={styles.page} stamp={externalStamp(at)}>
        {/* 0.5.75 (A6 part 4): an invoice with VAT is a tax invoice, with the
            VATINs and the date of supply (the Tax Authority's sample). */}
        <Letterhead title={hasVat ? "Tax Invoice" : "Invoice"} subtitle={invoice.invoice_number} />
        {hasVat && companyVatin ? <LabeledValue label="Our VATIN" value={companyVatin} /> : null}

        <View style={styles.detailsRow}>
          <View>
            <LabeledValue label="Bill to" value={customer.name} />
            {customer.address ? <LabeledValue label="Address" value={customer.address} /> : null}
            {hasVat && customer.vatin ? <LabeledValue label="Customer VATIN" value={customer.vatin} /> : null}
            {customer.email ? <LabeledValue label="Email" value={customer.email} /> : null}
          </View>
          <View>
            <LabeledValue label="Date" value={invoice.date} />
            {hasVat ? <LabeledValue label="Date of supply" value={invoice.supply_date ?? invoice.date} /> : null}
            {invoice.due_date ? <LabeledValue label="Due date" value={invoice.due_date} /> : null}
            <LabeledValue label="Currency" value={invoice.currency} />
          </View>
        </View>

        {hasVat ? (
          <ItemizedTable
            columns={[
              { header: "Description", width: "34%" },
              { header: "Qty", width: "9%", align: "right" },
              { header: "Unit price", width: "17%", align: "right" },
              { header: "Amount", width: "17%", align: "right" },
              { header: "VAT", width: "23%", align: "right" },
            ]}
            rows={lineItems.map((li) => [
              li.description || "—",
              li.quantity,
              formatMoney(li.unit_price, invoice.currency),
              formatMoney(li.line_amount, invoice.currency),
              vatCell(li),
            ])}
          />
        ) : (
          <ItemizedTable
            columns={[
              { header: "Description", width: "46%" },
              { header: "Qty", width: "14%", align: "right" },
              { header: "Unit price", width: "20%", align: "right" },
              { header: "Amount", width: "20%", align: "right" },
            ]}
            rows={lineItems.map((li) => [
              li.description || "—",
              li.quantity,
              formatMoney(li.unit_price, invoice.currency),
              formatMoney(li.line_amount, invoice.currency),
            ])}
          />
        )}

        {hasVat ? (
          <>
            <View style={styles.subRow}>
              <Text style={styles.subLabel}>Subtotal (before VAT)</Text>
              <Text style={styles.subValue}>{formatMoney(subtotal, invoice.currency)}</Text>
            </View>
            <View style={styles.subRow}>
              <Text style={styles.subLabel}>VAT</Text>
              <Text style={styles.subValue}>{formatMoney(vat, invoice.currency)}</Text>
            </View>
          </>
        ) : null}
        <View style={styles.totalRow}>
          <Text style={styles.totalLabel}>{hasVat ? "Total due" : "Total"}</Text>
          <Text style={styles.totalValue}>{formatMoney(total, invoice.currency)}</Text>
        </View>

        <Text style={styles.note}>
          Please remit payment by the due date shown above. Contact us if you have any questions about this invoice.
        </Text>
      </PdfPage>
    </Document>
  );
}

// Kept as a plain-.ts-callable function (no JSX at the call site) so
// route.ts files that need the buffer don't have to become .tsx themselves.
export async function renderInvoicePdf(
  invoice: IssuedInvoiceRow,
  lineItems: InvoiceLineItemRow[],
  customer: CustomerRow,
  at = new Date(),
  // 0.5.75: SeaGuard's VATIN (Settings → getCompanyVatin), passed in so
  // rendering never reads the database.
  companyVatin = ""
): Promise<Buffer> {
  return renderPdfSafely(() => (
    <InvoiceDocument invoice={invoice} lineItems={lineItems} customer={customer} at={at} companyVatin={companyVatin} />
  ));
}
