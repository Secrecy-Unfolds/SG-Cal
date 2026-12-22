import { canModule } from "@/lib/orgModules";
import { countCrmAccountsByStatus, listAllCrmAccounts, listCrmOpportunities, type CrmOpportunityRow } from "@/lib/crm";
import { listOpenCrmFollowUps } from "@/lib/crmActivities";
import { CRM_OPEN_STAGES, crmDashboardFigures, type CrmMoney } from "@/lib/crmDashboard";
import {
  CRM_BID_DECISION_LABELS,
  CRM_ORG_TYPE_LABELS,
  CRM_SOURCE_LABELS,
  CRM_STAGE_LABELS,
  CRM_STATUS_LABELS,
  weightedValue,
} from "@/lib/crmDisplay";
import { formatDateOnly, formatMoney } from "@/lib/procurementDisplay";
import { roundMoney } from "@/lib/moneyPrecision";
import { toMuscatDateInput, todayMuscat } from "@/lib/time";
import { oneOfParam, type ReportDefinition } from "@/lib/reports/context";
import type { ReportColumn, ReportRow, ReportSection, ReportTable } from "@/lib/reports/types";

// The sales pipeline export (0.5.119, docs/erp-v6-roadmap.md "The user's
// list of 2026-12-15", item 3, Customer Relations item 7), for the CEO or a
// board meeting. The PDF: the headline figures, the pipeline by stage, the
// weighted forecast by expected close and the deals per owner (worked out by
// lib/crmDashboard.ts, so they match the Sales Dashboard), then every open
// opportunity, those on hold, the won and lost, and the follow-ups due in
// the next 30 days. The CSV holds one of: the opportunities, the customers
// and prospects, or the open follow-ups.
// Access is the Pipeline's own (View on Sales), and every download is logged
// as data access by the Reports route.

const CLOSED_SCOPES = ["year", "all", "none"] as const;
type ClosedScope = (typeof CLOSED_SCOPES)[number];
const CSV_VIEWS = ["opportunities", "customers", "followups"] as const;
type CsvView = (typeof CSV_VIEWS)[number];

const DUE_DAYS = 30;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

// OMR first, then the others by code; never added across currencies.
function currencyOrder(a: string, b: string): number {
  if (a === b) return 0;
  if (a === "OMR") return -1;
  if (b === "OMR") return 1;
  return a.localeCompare(b);
}

function amounts(byCurrency: Record<string, number>): string {
  const keys = Object.keys(byCurrency).sort(currencyOrder);
  return keys.length === 0 ? "—" : keys.map((c) => formatMoney(byCurrency[c], c)).join(" · ");
}

const values = (m: CrmMoney) => Object.fromEntries(Object.entries(m).map(([c, v]) => [c, v.value]));
const weighted = (m: CrmMoney) => Object.fromEntries(Object.entries(m).map(([c, v]) => [c, v.weighted]));

const tenderDue = (o: CrmOpportunityRow) => (o.tender_deadline ? toMuscatDateInput(new Date(o.tender_deadline)) : null);

function opportunityRow(o: CrmOpportunityRow): ReportRow {
  const value = Number(o.value) || 0;
  return {
    id: o.id,
    customer: o.customer_name,
    name: o.name,
    offering: o.offering,
    stage: CRM_STAGE_LABELS[o.stage],
    value: roundMoney(value, o.currency),
    probability: o.probability,
    weighted: roundMoney(weightedValue(value, o.probability), o.currency),
    expected_close: o.expected_close_on,
    owner: o.owner_name ?? "",
    source: CRM_SOURCE_LABELS[o.source],
    tender_due: tenderDue(o),
    bid_decision: o.bid_decision ? CRM_BID_DECISION_LABELS[o.bid_decision] : "",
    closed_on: o.closed_on,
    lost_reason: o.lost_reason,
    currency: o.currency,
  };
}

// Open first by expected close (no date last); closed by when, newest first.
const byClose = (a: CrmOpportunityRow, b: CrmOpportunityRow) =>
  (a.expected_close_on ?? "9999") < (b.expected_close_on ?? "9999") ? -1 : (a.expected_close_on ?? "9999") > (b.expected_close_on ?? "9999") ? 1 : a.name.localeCompare(b.name);
const byClosedDesc = (a: CrmOpportunityRow, b: CrmOpportunityRow) => (b.closed_on ?? "").localeCompare(a.closed_on ?? "") || a.name.localeCompare(b.name);

// Words and dates first, the amounts together at the right-hand end (a
// right-aligned amount beside left-aligned text reads as one cell).
const OPEN_COLUMNS: ReportColumn[] = [
  { key: "customer", header: "Customer", type: "text", width: 1.75 },
  { key: "name", header: "Opportunity", type: "text", width: 1.75 },
  { key: "stage", header: "Stage", type: "text", width: 1.2 },
  { key: "expected_close", header: "Expected close", type: "date", width: 0.95 },
  { key: "tender_due", header: "Tender due", type: "date", width: 0.95 },
  { key: "owner", header: "Owner", type: "text", width: 1.15 },
  { key: "value", header: "Value", type: "money", currencyKey: "currency", width: 1.3 },
  { key: "probability", header: "Prob. %", type: "integer", width: 0.7 },
  { key: "weighted", header: "Weighted", type: "money", currencyKey: "currency", width: 1.3 },
];

// The tables of totals: the counts as words too, so "1" doesn't run into
// the amount beside it.
const count = (n: number) => String(n);

export const crmPipelineReport: ReportDefinition = {
  catalog: {
    key: "crm_pipeline",
    label: "Sales pipeline",
    group: "Sales",
    description:
      "For the CEO or a board meeting: open deals and the weighted forecast, the pipeline by stage and by expected close, deals per owner, every open opportunity, what was won and lost, and the follow-ups due in the next 30 days.",
    fields: [
      {
        key: "closed",
        label: "Won and lost",
        type: "select",
        allLabel: "Closed in the last 12 months",
        options: [
          { value: "all", label: "All, however long ago" },
          { value: "none", label: "Leave them out" },
        ],
      },
      {
        key: "view",
        label: "CSV contents",
        type: "select",
        allLabel: "Opportunities",
        options: [
          { value: "customers", label: "All customers and prospects" },
          { value: "followups", label: "Open follow-ups" },
        ],
      },
    ],
  },

  // The Pipeline's own rule: anyone who can open Sales.
  async canRun(ctx) {
    return canModule(ctx.session, "sales", "view");
  },

  async build(params) {
    const closedScope: ClosedScope = oneOfParam<ClosedScope>(params, "closed", "Won and lost", CLOSED_SCOPES) ?? "year";
    const view: CsvView = oneOfParam<CsvView>(params, "view", "CSV contents", CSV_VIEWS) ?? "opportunities";
    const today = todayMuscat();
    const dueBy = new Date(Date.parse(`${today}T00:00:00Z`) + DUE_DAYS * 86_400_000).toISOString().slice(0, 10);

    const [opportunities, followUps, statusCounts] = await Promise.all([listCrmOpportunities(), listOpenCrmFollowUps(), countCrmAccountsByStatus()]);
    const f = crmDashboardFigures(opportunities, followUps, today);

    const open = opportunities.filter((o) => CRM_OPEN_STAGES.includes(o.stage)).sort(byClose);
    const onHold = opportunities.filter((o) => o.stage === "on_hold").sort(byClose);
    const closed = opportunities
      .filter((o) => (o.stage === "won" || o.stage === "lost") && (closedScope === "all" || (closedScope === "year" && o.closed_on !== null && o.closed_on >= f.win.since)))
      .sort(byClosedDesc);
    const due = followUps.filter((u) => u.follow_up_on <= dueBy);
    const overdue = due.filter((u) => u.follow_up_on < today).length;

    const sections: ReportSection[] = [
      {
        kind: "table",
        heading: "Pipeline by stage",
        columns: [
          { key: "stage", header: "Stage", type: "text", width: 1.4 },
          { key: "count", header: "Deals", type: "text", width: 0.6 },
          { key: "value", header: "Value", type: "text", width: 2.5 },
          { key: "weighted", header: "Weighted (value × probability)", type: "text", width: 2.5 },
        ],
        rows: [
          ...f.byStage.map((s) => ({ stage: CRM_STAGE_LABELS[s.stage], count: count(s.count), value: amounts(values(s.money)), weighted: amounts(weighted(s.money)) })),
          { stage: "Open (On hold left out)", count: count(f.open.count), value: amounts(values(f.open.money)), weighted: amounts(weighted(f.open.money)) },
        ],
      },
      {
        kind: "table",
        heading: "Weighted forecast by expected close",
        columns: [
          { key: "when", header: "Expected close", type: "text", width: 1.4 },
          { key: "count", header: "Deals", type: "text", width: 0.6 },
          { key: "weighted", header: "Weighted", type: "text", width: 2.5 },
          { key: "value", header: "Value", type: "text", width: 2.5 },
        ],
        rows: f.forecast.map((b) => ({ when: b.label, count: count(b.count), weighted: amounts(weighted(b.money)), value: amounts(values(b.money)) })),
      },
      {
        kind: "table",
        heading: "Deals per owner",
        columns: [
          { key: "owner", header: "Owner", type: "text", width: 1.4 },
          { key: "open", header: "Open", type: "text", width: 0.5 },
          { key: "open_value", header: "Open value", type: "text", width: 1.8 },
          { key: "weighted", header: "Weighted", type: "text", width: 1.8 },
          { key: "won", header: "Won", type: "text", width: 0.5 },
          { key: "won_value", header: `Won since ${formatDateOnly(f.win.since)}`, type: "text", width: 1.8 },
        ],
        rows: f.owners.map((o) => ({
          owner: o.name,
          open: count(o.open),
          open_value: amounts(values(o.openMoney)),
          weighted: amounts(weighted(o.openMoney)),
          won: count(o.won),
          won_value: amounts(o.wonMoney),
        })),
        emptyText: "No open or recently won deals.",
      },
      {
        kind: "table",
        heading: "Open opportunities",
        columns: OPEN_COLUMNS,
        rows: open.map(opportunityRow),
        emptyText: "No open opportunities.",
      },
    ];
    if (onHold.length > 0) {
      sections.push({ kind: "table", heading: "On hold", columns: OPEN_COLUMNS, rows: onHold.map(opportunityRow) });
    }
    if (closedScope !== "none") {
      sections.push({
        kind: "table",
        heading: closedScope === "all" ? "Won and lost" : `Won and lost since ${formatDateOnly(f.win.since)}`,
        columns: [
          { key: "closed_on", header: "Closed", type: "date", width: 0.9 },
          { key: "customer", header: "Customer", type: "text", width: 1.75 },
          { key: "name", header: "Opportunity", type: "text", width: 1.85 },
          { key: "stage", header: "Result", type: "text", width: 0.6 },
          { key: "owner", header: "Owner", type: "text", width: 1.15 },
          { key: "lost_reason", header: "Why lost", type: "text", width: 2.3 },
          { key: "value", header: "Value", type: "money", currencyKey: "currency", width: 1.3 },
        ],
        rows: closed.map(opportunityRow),
        emptyText: "None closed.",
      });
    }
    sections.push({
      kind: "table",
      heading: `Follow-ups due in the next ${DUE_DAYS} days`,
      columns: [
        { key: "date", header: "Due", type: "date", width: 0.9 },
        { key: "customer", header: "Customer", type: "text", width: 1.6 },
        { key: "opportunity", header: "Opportunity", type: "text", width: 1.6 },
        { key: "what", header: "Next step", type: "text", width: 2.6 },
        { key: "who", header: "For", type: "text", width: 1.1 },
      ],
      rows: due.map((u) => ({ date: u.follow_up_on, customer: u.customer_name, opportunity: u.opportunity_name ?? "", what: u.next_step || u.subject, who: u.for_name ?? "" })),
      emptyText: "Nothing due.",
    });

    // ---- The CSV ----
    let csv: ReportTable;
    if (view === "customers") {
      const openCount = new Map<number, number>();
      for (const o of open) openCount.set(o.customer_id, (openCount.get(o.customer_id) ?? 0) + 1);
      csv = {
        kind: "table",
        columns: [
          { key: "name", header: "Name", type: "text" },
          { key: "type", header: "Type", type: "text" },
          { key: "status", header: "Status", type: "text" },
          { key: "country", header: "Country", type: "text" },
          { key: "owner", header: "Account owner", type: "text" },
          { key: "main_contact", header: "Main contact", type: "text" },
          { key: "email", header: "Email", type: "text" },
          { key: "phone", header: "Phone", type: "text" },
          { key: "website", header: "Website", type: "text" },
          { key: "open", header: "Open opportunities", type: "integer" },
          { key: "all", header: "All opportunities", type: "integer" },
          { key: "in_accounting", header: "In Accounting", type: "text" },
        ],
        rows: (await listAllCrmAccounts()).map((a) => ({
          name: a.name,
          type: CRM_ORG_TYPE_LABELS[a.org_type],
          status: CRM_STATUS_LABELS[a.status],
          country: a.country,
          owner: a.owner_name ?? "",
          main_contact: a.primary_contact ?? "",
          email: a.email,
          phone: a.phone,
          website: a.website,
          open: openCount.get(a.id) ?? 0,
          all: a.opportunity_count,
          in_accounting: a.in_accounting ? "yes" : "no",
        })),
      };
    } else if (view === "followups") {
      csv = {
        kind: "table",
        columns: [
          { key: "date", header: "Due", type: "date" },
          { key: "overdue", header: "Overdue", type: "text" },
          { key: "customer", header: "Customer", type: "text" },
          { key: "opportunity", header: "Opportunity", type: "text" },
          { key: "what", header: "Next step", type: "text" },
          { key: "who", header: "For", type: "text" },
        ],
        rows: followUps.map((u) => ({
          date: u.follow_up_on,
          overdue: u.follow_up_on < today ? "yes" : "no",
          customer: u.customer_name,
          opportunity: u.opportunity_name ?? "",
          what: u.next_step || u.subject,
          who: u.for_name ?? "",
        })),
      };
    } else {
      csv = {
        kind: "table",
        columns: [
          { key: "id", header: "ID", type: "integer" },
          { key: "customer", header: "Customer", type: "text" },
          { key: "name", header: "Opportunity", type: "text" },
          { key: "offering", header: "What we offer", type: "text" },
          { key: "stage", header: "Stage", type: "text" },
          { key: "value", header: "Value", type: "money", currencyKey: "currency" },
          { key: "currency", header: "Currency", type: "text" },
          { key: "probability", header: "Probability %", type: "integer" },
          { key: "weighted", header: "Weighted", type: "money", currencyKey: "currency" },
          { key: "expected_close", header: "Expected close", type: "date" },
          { key: "owner", header: "Owner", type: "text" },
          { key: "source", header: "Source", type: "text" },
          { key: "tender_due", header: "Tender due", type: "date" },
          { key: "bid_decision", header: "Bid decision", type: "text" },
          { key: "closed_on", header: "Closed on", type: "date" },
          { key: "lost_reason", header: "Why lost", type: "text" },
        ],
        rows: [...open, ...onHold, ...closed].map(opportunityRow),
      };
    }

    const customers = Object.values(statusCounts).reduce<number>((a, b) => a + (b ?? 0), 0);
    const closedLabel = closedScope === "all" ? "Won and lost: all" : closedScope === "none" ? "Won and lost left out" : "Won and lost: last 12 months";
    return {
      title: "Sales pipeline",
      subtitle: `As at ${formatDateOnly(today)} · ${closedLabel} · Confidential`,
      filenameBase: `sales-pipeline-${today}`,
      landscape: true,
      summary: [
        { label: "Open deals", value: `${f.open.count}${f.open.count > 0 ? `: ${amounts(values(f.open.money))}` : ""}` },
        { label: "Weighted forecast", value: amounts(weighted(f.open.money)) },
        {
          label: "Win rate, 12 months",
          value: f.win.rate === null ? "None closed" : `${f.win.rate}% (${f.win.won} won, ${f.win.lost} lost)`,
        },
        { label: "Won, 12 months", value: amounts(f.win.wonValue) },
        { label: "On hold", value: String(onHold.length) },
        { label: "Customers and prospects", value: `${customers} (${plural(statusCounts.prospect ?? 0, "prospect")}, ${plural(statusCounts.active ?? 0, "customer")})` },
        { label: `Follow-ups due in ${DUE_DAYS} days`, value: `${due.length} (${overdue} overdue)` },
      ],
      sections,
      csv,
    };
  },
};
