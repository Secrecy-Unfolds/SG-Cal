import { canModule } from "@/lib/orgModules";
import { getCapState, type CapState } from "@/lib/capTable";
import {
  CAP_BASIS_LABELS,
  CAP_CLASS_KIND_LABELS,
  CAP_EVENT_LABELS,
  CAP_HOLDER_KIND_LABELS,
  capTableRows,
  capTotals,
  classTotals,
  convertibleTermsLabel,
  dilutionHistory,
  entryChangeText,
  formatPct,
  formatShares,
  formatUnitPrice,
  fullyDilutedAfterEach,
  holdingsOf,
  pctOf,
} from "@/lib/capTableDisplay";
import { groupedAmount } from "@/lib/relationsDisplay";
import { formatDateOnly } from "@/lib/procurementDisplay";
import { formatAmount } from "@/lib/moneyPrecision";
import { todayMuscat } from "@/lib/time";
import { oneOfParam, type ReportDefinition } from "@/lib/reports/context";
import type { ReportColumn, ReportRow, ReportSection, ReportTable } from "@/lib/reports/types";

// The cap table export (0.5.125, docs/erp-v6-roadmap.md "Investor &
// Government Relations" item 12), for the CEO, the board or an investor's
// due diligence. The PDF: ownership, the share classes, dilution by round,
// the SAFEs and notes, and every entry. The CSV holds one of: ownership,
// the entries, or dilution by round. Access is the module's own (View on
// Investor & Government Relations); the Reports route logs each download
// as data access.

const CSV_VIEWS = ["ownership", "entries", "dilution"] as const;
type CsvView = (typeof CSV_VIEWS)[number];

const pct = (p: number) => Number(p.toFixed(3));

export function buildCapTableReport(state: CapState, view: CsvView, today: string) {
  const basis = state.basis;
  const holdings = holdingsOf(state.events.flatMap((e) => e.lines));
  const totals = capTotals(holdings);
  const fd = totals.fullyDiluted;
  const holderMap = new Map(state.holders.map((h) => [h.id, h]));
  const classMap = new Map(state.classes.map((c) => [c.id, c]));
  const name = (id: number) => holderMap.get(id)?.name ?? "—";
  const className = (id: number | null) => classMap.get(id ?? 0)?.name ?? "Shares";
  const shown = (units: number) => (basis === "percent" ? formatPct(pctOf(units, fd)) : `${formatShares(units)} (${formatPct(pctOf(units, fd))})`);
  const shares = basis === "shares";

  const ownershipColumns: ReportColumn[] = [
    { key: "holder", header: "Holder", type: "text", width: 2 },
    { key: "kind", header: "Kind", type: "text", width: 0.9 },
    { key: "holds", header: "Holds", type: "text", width: 2.6 },
    ...(shares ? [{ key: "units", header: "Shares, fully diluted", type: "number" as const, width: 1.2, decimals: 0 }] : []),
    { key: "issued_pct", header: "Issued %", type: "number", width: 0.8, decimals: 3 },
    { key: "fd_pct", header: "Fully diluted %", type: "number", width: 1, decimals: 3 },
  ];
  const ownershipRows: ReportRow[] = capTableRows(holdings).map((r) => ({
    holder: name(r.holder_id),
    kind: CAP_HOLDER_KIND_LABELS[holderMap.get(r.holder_id)?.kind ?? "other"],
    holds: [
      ...r.byClass.map((c) => `${className(c.class_id)}: ${shown(c.units)}`),
      ...(r.options > 0 ? [`Options: ${shown(r.options)}`] : []),
      ...(r.pool > 0 ? [`Not granted: ${shown(r.pool)}`] : []),
    ].join("; "),
    units: shares ? Math.round(r.shares + r.options + r.pool) : null,
    issued_pct: r.shares > 0 ? pct(r.issuedPct) : null,
    fd_pct: pct(r.fdPct),
  }));

  const classRows: ReportRow[] = state.classes.map((c) => {
    const t = classTotals(holdings).find((x) => x.class_id === c.id);
    return {
      cls: c.name,
      kind: CAP_CLASS_KIND_LABELS[c.kind],
      preference: c.kind === "preferred" ? `${Number(c.liquidation_multiple)}x ${c.participating ? "participating" : "non-participating"}` : "",
      units: shares && t ? Math.round(t.units) : null,
      issued_pct: t ? pct(t.issuedPct) : null,
      fd_pct: t ? pct(t.fdPct) : null,
    };
  });

  const dilution = dilutionHistory(state.events);
  const dilutionColumns: ReportColumn[] = [
    { key: "holder", header: "Holder", type: "text", width: 2 },
    ...dilution.map((c, i) => ({
      key: `c${i}`,
      header:
        c.kind === "now"
          ? "Now"
          : `${c.kind === "opening" ? "Opening" : state.events.find((e) => e.id === c.event_id)?.round_name ?? "Round"}, ${formatDateOnly(c.happened_on)}`,
      type: "number" as const,
      width: 1,
      decimals: 3,
    })),
  ];
  const last = dilution[dilution.length - 1];
  const dilutionRows: ReportRow[] = [...new Set(dilution.flatMap((c) => Object.keys(c.pct).map(Number)))]
    .sort((a, b) => (last?.pct[b] ?? 0) - (last?.pct[a] ?? 0))
    .map((id) => {
      const row: ReportRow = { holder: name(id) };
      dilution.forEach((c, i) => {
        row[`c${i}`] = c.pct[id] !== undefined ? pct(c.pct[id]) : null;
      });
      return row;
    });

  const convertibleRows: ReportRow[] = state.convertibles.map((c) => ({
    holder: c.holder_name,
    terms: convertibleTermsLabel(c, groupedAmount),
    amount: formatAmount(c.amount, c.currency),
    currency: c.currency,
    signed: c.issued_on,
    maturity: c.maturity_on,
    status: c.converted_event_id !== null ? `Converted ${c.converted_on ? formatDateOnly(c.converted_on) : ""}`.trim() : c.cancelled ? "Cancelled" : "Outstanding",
  }));

  const fdAfter = fullyDilutedAfterEach(state.events);
  const entryRows: ReportRow[] = [...state.events].reverse().map((e) => ({
    date: e.happened_on,
    entry: e.kind === "round" ? `${CAP_EVENT_LABELS.round}: ${e.round_name ?? ""}` : CAP_EVENT_LABELS[e.kind],
    changed: entryChangeText(e, fdAfter.get(e.id) ?? 0, name, className, groupedAmount) + (e.note ? ` (${e.note})` : ""),
    price: e.unit_price && e.currency ? `${formatUnitPrice(Number(e.unit_price))} ${e.currency} per ${e.basis === "shares" ? "share" : "unit"}` : "",
    by: e.created_by_name ?? "",
  }));

  const entryColumns: ReportColumn[] = [
    { key: "date", header: "Date", type: "date", width: 0.9 },
    { key: "entry", header: "Entry", type: "text", width: 1.6 },
    { key: "changed", header: "What changed", type: "text", width: 4.5 },
    { key: "price", header: "Price", type: "text", width: 1.3 },
    { key: "by", header: "By", type: "text", width: 1 },
  ];

  const sections: ReportSection[] = [
    { kind: "table", heading: "Ownership", columns: ownershipColumns, rows: ownershipRows, emptyText: "Nothing on the cap table yet." },
    {
      kind: "table",
      heading: "Share classes",
      columns: [
        { key: "cls", header: "Class", type: "text", width: 1.8 },
        { key: "kind", header: "Kind", type: "text", width: 1 },
        { key: "preference", header: "Liquidation preference", type: "text", width: 1.8 },
        ...(shares ? [{ key: "units", header: "Shares", type: "number" as const, width: 1, decimals: 0 }] : []),
        { key: "issued_pct", header: "Issued %", type: "number", width: 0.8, decimals: 3 },
        { key: "fd_pct", header: "Fully diluted %", type: "number", width: 1, decimals: 3 },
      ],
      rows: classRows,
    },
  ];
  if (dilution.length > 0) sections.push({ kind: "table", heading: "Dilution by round (fully diluted %)", columns: dilutionColumns, rows: dilutionRows });
  sections.push({
    kind: "table",
    heading: "SAFEs and convertible notes",
    columns: [
      { key: "holder", header: "Holder", type: "text", width: 1.6 },
      { key: "terms", header: "Terms", type: "text", width: 2.6 },
      { key: "amount", header: "Amount", type: "money", currencyKey: "currency", width: 1.3, decimals: 3 },
      { key: "signed", header: "Signed", type: "date", width: 0.9 },
      { key: "maturity", header: "Matures", type: "date", width: 0.9 },
      { key: "status", header: "Status", type: "text", width: 1.2 },
    ],
    rows: convertibleRows,
    emptyText: "None.",
  });
  sections.push({ kind: "table", heading: "Entries", breakBefore: true, columns: entryColumns, rows: entryRows, emptyText: "No entries yet." });

  let csv: ReportTable = { kind: "table", columns: ownershipColumns, rows: ownershipRows };
  if (view === "entries") csv = { kind: "table", columns: entryColumns, rows: entryRows };
  if (view === "dilution") csv = { kind: "table", columns: dilutionColumns, rows: dilutionRows };

  const outstanding = state.convertibles.filter((c) => !c.cancelled && c.converted_event_id === null).length;
  return {
    title: "Cap table",
    subtitle: `As at ${today} · ${CAP_BASIS_LABELS[basis]} · Confidential`,
    filenameBase: `cap-table-${today}`,
    landscape: true,
    summary: [
      { label: "Basis", value: CAP_BASIS_LABELS[basis] },
      { label: "Holders", value: String(ownershipRows.filter((r) => r.kind !== CAP_HOLDER_KIND_LABELS.pool).length) },
      {
        label: "Issued",
        value: shares ? `${formatShares(totals.issued)} shares of ${formatShares(fd)} fully diluted` : `${formatPct(pctOf(totals.issued, fd))} of fully diluted`,
      },
      { label: "Options granted", value: formatPct(pctOf(totals.options, fd)) },
      { label: "Option pool not granted", value: formatPct(pctOf(totals.pool, fd)) },
      { label: "SAFEs and notes outstanding", value: String(outstanding) },
    ],
    sections,
    csv,
  };
}

export const capTableReport: ReportDefinition = {
  catalog: {
    key: "cap_table",
    label: "Cap table",
    group: "Investor & Government Relations",
    description:
      "For the CEO, the board or an investor's due diligence: who owns what (issued and fully diluted), the share classes, dilution by round, the SAFEs and notes, and every entry.",
    fields: [
      {
        key: "view",
        label: "CSV contents",
        type: "select",
        allLabel: "Ownership (one row per holder)",
        options: [
          { value: "entries", label: "Every entry" },
          { value: "dilution", label: "Dilution by round" },
        ],
      },
    ],
  },

  async canRun(ctx) {
    return canModule(ctx.session, "relations", "view");
  },

  async build(params) {
    const view: CsvView = oneOfParam<CsvView>(params, "view", "CSV contents", CSV_VIEWS) ?? "ownership";
    return buildCapTableReport(await getCapState(), view, todayMuscat());
  },
};
