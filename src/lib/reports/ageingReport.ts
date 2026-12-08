import type { ReportContext, ReportDefinition } from "@/lib/reports/context";
import { oneOfParam } from "@/lib/reports/context";
import type { ReportColumn, ReportResult, ReportRow, ReportTable } from "@/lib/reports/types";
import { loadAgeing } from "@/lib/ageing";
import { AGE_BUCKETS, type AgeingSummary } from "@/lib/ageingDisplay";
import { formatAmount } from "@/lib/moneyPrecision";
import { formatMoney } from "@/lib/procurementDisplay";

// Money owed (0.5.70, A4 part 3): Accounting → Money owed as a PDF / CSV.
// The same figures (lib/ageing.ts), as of today. Admin-level, like the tab
// and the journal's statements. The PDF has a table per side (customer or
// vendor rows with the five age groups); the CSV holds every open document,
// one per row, for Excel.

const SIDES = ["receivables", "payables"] as const;
type Side = (typeof SIDES)[number];
const SIDE_LABELS: Record<Side, string> = { receivables: "Customers owe us", payables: "We owe vendors" };

const money = (key: string, header: string): ReportColumn => ({ key, header, type: "money", currencyKey: "currency" });

function sideTable(side: Side, summary: AgeingSummary): ReportTable {
  const rows: ReportRow[] = summary.rows.map((r) => ({
    party: r.party,
    currency: r.currency,
    documents: r.documents.length,
    ...Object.fromEntries(AGE_BUCKETS.map((b) => [b.key, r.buckets[b.key] ? formatAmount(r.buckets[b.key], r.currency) : null])),
    total: formatAmount(r.total, r.currency),
  }));
  for (const t of summary.totals) {
    rows.push({
      party: `Total ${t.currency}`,
      currency: t.currency,
      documents: t.documents,
      ...Object.fromEntries(AGE_BUCKETS.map((b) => [b.key, t.buckets[b.key] ? formatAmount(t.buckets[b.key], t.currency) : null])),
      total: formatAmount(t.total, t.currency),
    });
  }
  return {
    kind: "table",
    title: SIDE_LABELS[side],
    columns: [
      { key: "party", header: side === "receivables" ? "Customer" : "Vendor", type: "text", width: 2 },
      { key: "currency", header: "Currency", type: "text" },
      { key: "documents", header: "Documents", type: "integer" },
      ...AGE_BUCKETS.map((b) => money(b.key, b.label)),
      money("total", "Total"),
    ],
    rows,
    emptyText: side === "receivables" ? "No sent invoice is waiting for payment." : "No vendor invoice is waiting for payment.",
  };
}

export const ageingReport: ReportDefinition = {
  catalog: {
    key: "money-owed",
    label: "Money owed (ageing)",
    group: "Finance",
    description:
      "What customers owe us and what we owe vendors as of today, by days past the due date (not due yet, 1–30, 31–60, 61–90, over 90), per customer or vendor and currency.",
    fields: [
      {
        key: "side",
        label: "Show",
        type: "select",
        allLabel: "Both",
        options: SIDES.map((s) => ({ value: s, label: SIDE_LABELS[s] })),
      },
    ],
  },
  async canRun(ctx: ReportContext) {
    return ctx.isAdmin;
  },
  async build(params): Promise<ReportResult> {
    const side = oneOfParam(params, "side", "Show", SIDES);
    const sides: Side[] = side ? [side] : [...SIDES];
    const data = await loadAgeing();

    const summary: ReportResult["summary"] = [];
    for (const s of sides) {
      for (const t of data[s].totals) {
        summary.push({ label: `${SIDE_LABELS[s]} (${t.currency})`, value: formatMoney(t.total, t.currency) });
        if (t.buckets.d90_plus) summary.push({ label: `Over 90 days (${t.currency})`, value: formatMoney(t.buckets.d90_plus, t.currency) });
      }
    }
    if (summary.length === 0) summary.push({ label: "Open documents", value: "None" });

    const csvRows: ReportRow[] = sides.flatMap((s) =>
      data[s].rows.flatMap((r) =>
        r.documents.map((d) => ({
          side: SIDE_LABELS[s],
          party: r.party,
          number: d.number,
          date: d.date,
          due_date: d.dueDate,
          days_late: Math.max(0, d.daysPastDue),
          age: AGE_BUCKETS.find((b) => b.key === d.bucket)?.label ?? "",
          outstanding: formatAmount(d.outstanding, d.currency),
          currency: d.currency,
        }))
      )
    );

    return {
      title: "Money owed",
      subtitle: `As of ${data.today} · ${side ? SIDE_LABELS[side] : "Customers and vendors"}`,
      filenameBase: `money-owed-${data.today}`,
      summary,
      sections: sides.map((s) => sideTable(s, data[s])),
      csv: {
        kind: "table",
        columns: [
          { key: "side", header: "Side", type: "text" },
          { key: "party", header: "Customer or vendor", type: "text" },
          { key: "number", header: "Document", type: "text" },
          { key: "date", header: "Date", type: "date" },
          { key: "due_date", header: "Due date", type: "date" },
          { key: "days_late", header: "Days late", type: "integer" },
          { key: "age", header: "Age group", type: "text" },
          money("outstanding", "Still due"),
          { key: "currency", header: "Currency", type: "text" },
        ],
        rows: csvRows,
      },
      landscape: true,
    };
  },
};
