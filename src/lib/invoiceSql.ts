// An invoice's sums, in SQL, for every query that needs them (0.5.72, A6
// part 1): the lines before VAT, their VAT, and the total due (both). Kept
// in one place so the invoice list, payments, the ledger and Money owed
// can't disagree. `alias` is the issued_invoices alias in the query.
export const invoiceSubtotalSql = (alias: string) =>
  `COALESCE((SELECT SUM(li.line_amount) FROM invoice_line_items li WHERE li.invoice_id = ${alias}.id), 0)`;
export const invoiceVatSql = (alias: string) =>
  `COALESCE((SELECT SUM(li.vat_amount) FROM invoice_line_items li WHERE li.invoice_id = ${alias}.id), 0)`;
export const invoiceTotalSql = (alias: string) =>
  `COALESCE((SELECT SUM(li.line_amount + li.vat_amount) FROM invoice_line_items li WHERE li.invoice_id = ${alias}.id), 0)`;

// What's been received towards an invoice, VAT included (0.5.81): its
// payments' ledger rows hold the part before VAT in `amount` and the VAT
// part in `vat_amount`, like every other ledger row, so income counts only
// what's SeaGuard's.
export const invoiceReceivedSql = (alias: string) =>
  `COALESCE((SELECT SUM(r.amount + COALESCE(r.vat_amount, 0)) FROM accounting_transactions r WHERE r.customer_invoice_id = ${alias}.id), 0)`;
export const invoiceVatReceivedSql = (alias: string) =>
  `COALESCE((SELECT SUM(COALESCE(r.vat_amount, 0)) FROM accounting_transactions r WHERE r.customer_invoice_id = ${alias}.id), 0)`;
