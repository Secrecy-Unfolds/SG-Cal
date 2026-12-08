import type { ReportContext, ReportDefinition } from "@/lib/reports/context";
import { ReportInputError } from "@/lib/reports/context";
import type { ReportResult, ReportRow } from "@/lib/reports/types";
import { loadVatReturn } from "@/lib/vatReturn";
import { parseQuarterKey, quarterKey, quarterLabel, recentQuarters, type ValueAndVat } from "@/lib/vatReturnDisplay";
import { VAT_TYPE_LABELS } from "@/lib/invoicesDisplay";
import { formatAmount } from "@/lib/moneyPrecision";
import { formatMoney } from "@/lib/procurementDisplay";
import { toMuscatDateInput } from "@/lib/time";

// The VAT return as a PDF / CSV (0.5.76, A6 part 5): Accounting → VAT return's
// figures for one quarter, in the form's sections; the CSV lists every
// document in it. Admin-level, like the tab and the journal's statements.

const line = (label: string, l: ValueAndVat, currency: string, withVat = true) => ({
  label,
  value: `${formatMoney(l.value, currency)}${withVat ? ` · VAT ${formatMoney(l.vat, currency)}` : ""}`,
});

export const vatReturnReport: ReportDefinition = {
  catalog: {
    key: "vat-return",
    label: "VAT return",
    group: "Finance",
    description:
      "One quarter's VAT return in the form's sections: sales and purchases by VAT type, the VAT from the books, and the net to pay or reclaim. The CSV lists every document in it.",
    fields: [
      {
        key: "quarter",
        label: "Quarter",
        type: "select",
        required: true,
        // The current quarter and the seven before it, as of when the server
        // started; an older one can still be asked for by its key.
        options: recentQuarters(toMuscatDateInput(new Date())).map((q) => ({ value: quarterKey(q), label: quarterLabel(q) })),
      },
    ],
  },
  async canRun(ctx: ReportContext) {
    return ctx.isAdmin;
  },
  async build(params): Promise<ReportResult> {
    const quarter = parseQuarterKey(params.quarter);
    if (!quarter) throw new ReportInputError("Choose a quarter");
    const r = await loadVatReturn(quarter);
    const cur = r.baseCurrency;
    const csvRows: ReportRow[] = r.documents.map((d) => ({
      side: d.kind === "sale" ? "Sale" : "Purchase",
      vat_type: VAT_TYPE_LABELS[d.vatType],
      source: d.source,
      party: d.party,
      date: d.date,
      value: formatAmount(d.value, d.currency),
      vat: formatAmount(d.vat, d.currency),
      currency: d.currency,
      base_value: d.baseValue === null ? null : formatAmount(d.baseValue, cur),
      base_vat: d.baseVat === null ? null : formatAmount(d.baseVat, cur),
    }));
    const notes: { label: string; value: string }[] = [];
    if (r.differences.output !== 0) notes.push({ label: "Output VAT: books less documents", value: formatMoney(r.differences.output, cur) });
    if (r.differences.input !== 0) notes.push({ label: "Input VAT: books less documents", value: formatMoney(r.differences.input, cur) });
    if (r.unconverted.length > 0) {
      notes.push({ label: "Left out, no exchange rate", value: r.unconverted.map((d) => `${d.source} (${d.currency})`).join(", ") });
    }
    return {
      title: "VAT return",
      subtitle: `${r.label} · ${r.from} to ${r.to} · in ${cur} · box numbers to follow`,
      filenameBase: `vat-return-${r.quarter}`,
      summary: [
        { label: "Output VAT (books)", value: formatMoney(r.books.outputVat, cur) },
        { label: "Input VAT (books)", value: formatMoney(r.books.inputVat, cur) },
        { label: r.net >= 0 ? "Net VAT to pay" : "Net VAT to reclaim", value: formatMoney(Math.abs(r.net), cur) },
      ],
      sections: [
        {
          kind: "fields",
          title: "Sales (supplies in Oman)",
          fields: [
            line(VAT_TYPE_LABELS.standard, r.sales.standard, cur),
            line(VAT_TYPE_LABELS.zero_rated, r.sales.zeroRated, cur, false),
            line(VAT_TYPE_LABELS.exempt, r.sales.exempt, cur, false),
            line("Total sales", r.sales.total, cur),
          ],
        },
        {
          kind: "fields",
          title: "Purchases",
          fields: [
            line(`${VAT_TYPE_LABELS.standard} (VAT reclaimable)`, r.purchases.standard, cur),
            line("Zero-rated or exempt", r.purchases.other, cur, false),
            line("Total purchases", r.purchases.total, cur),
          ],
        },
        {
          kind: "fields",
          title: "VAT for the quarter (from the books)",
          fields: [
            { label: "VAT due on sales (Output VAT)", value: formatMoney(r.books.outputVat, cur) },
            { label: "VAT reclaimable on purchases (Input VAT)", value: formatMoney(r.books.inputVat, cur) },
            { label: r.net >= 0 ? "Net VAT to pay" : "Net VAT to reclaim", value: formatMoney(Math.abs(r.net), cur) },
            ...notes,
          ],
        },
      ],
      csv: {
        kind: "table",
        columns: [
          { key: "side", header: "Side", type: "text" },
          { key: "vat_type", header: "VAT type", type: "text" },
          { key: "source", header: "Document", type: "text" },
          { key: "party", header: "Customer, vendor or description", type: "text" },
          { key: "date", header: "Date", type: "date" },
          { key: "value", header: "Value (before VAT)", type: "money", currencyKey: "currency" },
          { key: "vat", header: "VAT", type: "money", currencyKey: "currency" },
          { key: "currency", header: "Currency", type: "text" },
          { key: "base_value", header: `Value (${cur})`, type: "number" },
          { key: "base_vat", header: `VAT (${cur})`, type: "number" },
        ],
        rows: csvRows,
      },
    };
  },
};
