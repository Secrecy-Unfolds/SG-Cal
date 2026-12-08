import { query } from "@/lib/db";
import { getBaseCurrency } from "@/lib/settings";
import { getExchangeRateSnapshot } from "@/lib/exchangeRates";
import { convertToBaseForDate } from "@/lib/currencyDisplay";
import { roundMoney } from "@/lib/moneyPrecision";
import { isVatType, type VatType } from "@/lib/invoicesDisplay";
import { buildVatReturn, quarterRange, type Quarter, type VatDocument, type VatReturn } from "@/lib/vatReturnDisplay";

// The VAT return's figures for a quarter (0.5.76, A6 part 5; the layout and
// the sums are in lib/vatReturnDisplay.ts).
//
// - Sales: sent or paid customer invoices dated in the quarter, their lines
//   grouped by VAT type (outside scope left out); and taxable income typed
//   into the Ledger by hand (standard), not a customer invoice's row or
//   payment.
// - Purchases: vendor invoices dated in the quarter (outside scope left
//   out); and taxable expenses typed in by hand (standard), not a vendor
//   invoice's own row.
// - The VAT itself: the books' Output VAT and Input VAT accounts for entries
//   dated in the quarter, in the base currency.

type Row = { kind: "sale" | "purchase"; vat_type: string; source: string; party: string; date: string; currency: string; value: string; vat: string };

export async function loadVatReturn(quarter: Quarter): Promise<VatReturn> {
  const { from, to } = quarterRange(quarter);
  const [docs, books, baseCurrency, snapshot] = await Promise.all([
    query<Row>(
      `SELECT 'sale' AS kind, li.vat_type, 'Invoice ' || i.invoice_number AS source, c.name AS party, i.date::text AS date, i.currency,
              SUM(li.line_amount)::text AS value, SUM(li.vat_amount)::text AS vat
       FROM issued_invoices i
       JOIN customers c ON c.id = i.customer_id
       JOIN invoice_line_items li ON li.invoice_id = i.id
       WHERE i.status IN ('sent', 'paid') AND i.date BETWEEN $1 AND $2 AND li.vat_type <> 'out_of_scope'
       GROUP BY i.id, i.invoice_number, c.name, i.date, i.currency, li.vat_type
       UNION ALL
       SELECT 'sale', 'standard', 'Ledger #' || t.id, COALESCE(NULLIF(t.description, ''), t.category), t.date::text, t.currency,
              t.amount::text, COALESCE(t.vat_amount, 0)::text
       FROM accounting_transactions t
       WHERE t.type = 'income' AND t.status = 'approved' AND t.taxable AND t.date BETWEEN $1 AND $2
         AND t.customer_invoice_id IS NULL
         AND NOT EXISTS (SELECT 1 FROM issued_invoices i WHERE i.transaction_id = t.id)
       UNION ALL
       SELECT 'purchase', vi.vat_type, 'Vendor invoice ' || COALESCE(NULLIF(vi.invoice_number, ''), '#' || vi.id), po.vendor_name,
              vi.invoice_date::text, vi.currency, vi.amount::text, vi.vat_amount::text
       FROM vendor_invoices vi
       JOIN purchase_orders po ON po.id = vi.purchase_order_id
       WHERE vi.invoice_date BETWEEN $1 AND $2 AND vi.vat_type <> 'out_of_scope' AND vi.status = 'approved'
       UNION ALL
       SELECT 'purchase', 'standard', 'Ledger #' || t.id, COALESCE(NULLIF(t.description, ''), t.category), t.date::text, t.currency,
              t.amount::text, COALESCE(t.vat_amount, 0)::text
       FROM accounting_transactions t
       WHERE t.type = 'expense' AND t.status = 'approved' AND t.taxable AND t.date BETWEEN $1 AND $2
         AND NOT EXISTS (SELECT 1 FROM vendor_invoices v WHERE v.transaction_id = t.id)
       ORDER BY 1, 5, 3`,
      [from, to]
    ),
    query<{ system_key: string; dr: string; cr: string }>(
      `SELECT a.system_key, COALESCE(SUM(l.debit_base), 0)::text AS dr, COALESCE(SUM(l.credit_base), 0)::text AS cr
       FROM gl_journal_lines l
       JOIN gl_journal_entries e ON e.id = l.entry_id
       JOIN gl_accounts a ON a.id = l.account_id
       WHERE a.system_key IN ('vat_output', 'vat_input') AND e.entry_date BETWEEN $1 AND $2
       GROUP BY a.system_key`,
      [from, to]
    ),
    getBaseCurrency(),
    getExchangeRateSnapshot(),
  ]);

  const documents: VatDocument[] = docs.rows.map((r) => {
    const value = parseFloat(r.value) || 0;
    const vat = parseFloat(r.vat) || 0;
    const toBase = (amount: number) => {
      const converted = convertToBaseForDate(amount, r.currency, r.date, baseCurrency, snapshot);
      return converted === null ? null : roundMoney(converted, baseCurrency);
    };
    return {
      kind: r.kind,
      vatType: (isVatType(r.vat_type) ? r.vat_type : "standard") as VatType,
      source: r.source,
      party: r.party,
      date: r.date,
      currency: r.currency,
      value,
      vat,
      baseValue: toBase(value),
      baseVat: toBase(vat),
    };
  });
  const side = (key: string) => books.rows.find((b) => b.system_key === key);
  const output = side("vat_output");
  const input = side("vat_input");
  return buildVatReturn({
    quarter,
    baseCurrency,
    documents,
    books: {
      outputVat: output ? parseFloat(output.cr) - parseFloat(output.dr) : 0,
      inputVat: input ? parseFloat(input.dr) - parseFloat(input.cr) : 0,
    },
  });
}
