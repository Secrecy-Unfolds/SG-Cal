// Client-safe types for the Reports page (docs/erp-v6-roadmap.md, "Reports:
// PDF and CSV exports"). A report is built once as a ReportResult. The same
// result feeds both the PDF (lib/pdf/reportPdf.tsx, formatted values) and
// the CSV (lib/reports/csv.ts, raw values), so the two can't disagree.

// How a column's values are written:
//   text     as-is (CSV guards against spreadsheet formulas)
//   integer  a whole number
//   number   a plain number
//   money    a plain number in CSV; "1,234.50 OMR" in the PDF, the currency
//            taken from the row's `currencyKey` field (CSV keeps that as its
//            own column, so amounts stay summable)
//   date     "YYYY-MM-DD" in CSV; "17 Nov 2026" in the PDF
export type ReportColumnType = "text" | "integer" | "number" | "money" | "date";

export type ReportColumn = {
  key: string;
  header: string;
  type: ReportColumnType;
  // Money columns: the row field holding the currency code.
  currencyKey?: string;
  // Relative width in the PDF (default 1).
  width?: number;
  // Money and number columns: decimal places in the PDF (default 2). The
  // ledger's rial amounts use 3 (0.5.48).
  decimals?: number;
};

export type ReportCell = string | number | null;
export type ReportRow = Record<string, ReportCell>;

// Shared by every section kind (PDF only): `heading` is a larger title above
// the section (e.g. a person's name); `breakBefore` starts it on a new page.
type SectionLayout = { heading?: string; breakBefore?: boolean };

export type ReportTable = SectionLayout & {
  kind: "table";
  title?: string;
  columns: ReportColumn[];
  rows: ReportRow[];
  emptyText?: string;
};

// A label/value list (one record's details), PDF only.
export type ReportFields = SectionLayout & {
  kind: "fields";
  title?: string;
  fields: { label: string; value: string }[];
};

// How a value reads at a glance, as a coloured tag in the PDF: ok (green),
// warn (amber, e.g. a document expiring within 60 days), bad (red, e.g.
// expired), muted (grey, extra info like an age).
export type ReportTone = "ok" | "warn" | "bad" | "muted";

export type ReportProfileField = { label: string; value: string; tag?: { text: string; tone: ReportTone } };

// One person's profile page (Employee profile, 0.5.30), PDF only: a dark
// header card with photo, name, job and tags; key figures as tiles; then
// groups of details as cards, two side by side.
export type ReportProfile = SectionLayout & {
  kind: "profile";
  // A JPEG or PNG `data:` URI (lib/reports/profilePhoto.ts), or null: the
  // header then shows `initials` in a circle instead.
  photo: string | null;
  initials: string;
  name: string;
  headline: string;
  tags: string[];
  // Small label/value pairs on the header's right side.
  meta: { label: string; value: string }[];
  stats: { label: string; value: string; note?: string; tone?: ReportTone }[];
  groups: { title: string; fields: ReportProfileField[] }[];
  // KPI score per period, oldest first (0.5.32): the weighted average of the
  // period's scored goals, 1–5; null when nothing was scored yet.
  kpi?: { note: string; points: { label: string; score: number | null; goals: number }[] };
  // Career and salary timelines (0.5.32), oldest first.
  history?: ReportTimeline[];
};

export type ReportTimeline = {
  title: string;
  note?: string;
  entries: { date: string; label: string; detail: string; tag?: { text: string; tone: ReportTone } }[];
};

// A file added after the PDF's own pages (Employee profile, 0.5.32): a PDF's
// pages as they are, or a picture as a page of its own. Server-only.
export type ReportAttachment = { title: string; kind: "pdf" | "jpeg" | "png"; bytes: Uint8Array };

// A financial statement from the journal (profit and loss, balance sheet;
// 0.5.48), PDF only: section and group headings, accounts indented under
// them with their codes, and subtotals and totals in bold. Amounts are in
// `currency` with `decimals` places; the currency is said once, not on
// every row.
export type ReportStatementLine = {
  kind: "section" | "group" | "account" | "subtotal" | "total" | "result";
  depth: number;
  label: string;
  code: string | null;
  amount: number | null;
};

export type ReportStatement = SectionLayout & {
  kind: "statement";
  title?: string;
  currency: string;
  decimals: number;
  lines: ReportStatementLine[];
};

export type ReportSection = ReportTable | ReportFields | ReportProfile | ReportStatement;

export type ReportResult = {
  title: string;
  // What the report covers, already readable ("Category: Fixed · …").
  subtitle: string;
  // Filename without extension; ASCII, no spaces.
  filenameBase: string;
  // Headline figures, already formatted (PDF only).
  summary: { label: string; value: string }[];
  // Everything the PDF shows, in order.
  sections: ReportSection[];
  // The one table the CSV file holds (usually the detail rows).
  csv: ReportTable;
  landscape?: boolean;
  // Leave out the title block on the first page, when the report's first
  // section is its own title (a profile's header card, 0.5.30).
  noLetterhead?: boolean;
  // Files added after the PDF's pages (lib/pdf/attachDocuments.ts). The
  // CSV ignores them.
  attachments?: ReportAttachment[];
};

// ---- The Reports page's filter form ----

export type ReportOption = { value: string; label: string };

// Option lists the page loads per viewer (only the ones their reports use).
// glAccounts and costCenters feed the journal statements (0.5.48), which
// only Admin-level users run.
export type ReportOptionSource =
  | "departments"
  | "facilities"
  | "customers"
  | "kpiPeriods"
  | "employees"
  | "glAccounts"
  | "costCenters";

export type ReportField =
  | {
      key: string;
      label: string;
      type: "date";
      required?: boolean;
      // Filled in on the page when the form opens.
      defaultValue?: "monthStart" | "yearStart" | "today";
    }
  | { key: string; label: string; type: "select"; options: ReportOption[]; allLabel?: string; required?: boolean }
  | { key: string; label: string; type: "source"; source: ReportOptionSource; allLabel?: string; required?: boolean };

export type ReportGroup = "HR" | "Finance" | "Sales" | "Inventory" | "KPIs" | "Procurement" | "Investor & Government Relations";

export type ReportCatalogEntry = {
  key: string;
  label: string;
  group: ReportGroup;
  description: string;
  fields: ReportField[];
  // A PDF that comes in parts (0.5.55): when `field` (a source field) is
  // left on "everyone" and its list has more than `size` people, the
  // Reports page offers part 1, 2, … of `size` each (the `part` parameter)
  // instead of one file. A live download can be at most 4.5 MB (Vercel), and
  // a profile per person with photos outgrows that; one part at a time
  // stays well inside it. The CSV is always whole.
  pdfParts?: { field: string; size: number };
};
