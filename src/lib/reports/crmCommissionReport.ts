import { canModule } from "@/lib/orgModules";
import { listCrmCommissions, listCrmPartners, type CrmCommissionRow } from "@/lib/crmPartners";
import { crmYearBefore } from "@/lib/crmDashboard";
import { CRM_ORG_TYPE_LABELS, CRM_STAGE_LABELS } from "@/lib/crmDisplay";
import {
  CRM_COMMISSION_STATUS_LABELS,
  CRM_DD_DECISION_SHORT,
  CRM_PARTNER_KIND_LABELS,
  agreementTiming,
  commissionAmount,
  commissionStatus,
  commissionSummary,
  termsLabel,
  type CommissionMoney,
  type CrmCommissionStatus,
} from "@/lib/crmPartnersDisplay";
import { formatDateOnly, formatMoney } from "@/lib/procurementDisplay";
import { roundMoney } from "@/lib/moneyPrecision";
import { todayMuscat } from "@/lib/time";
import { oneOfParam, type ReportDefinition } from "@/lib/reports/context";
import type { ReportColumn, ReportRow, ReportSection, ReportTable } from "@/lib/reports/types";

// Partner commission (0.5.124, docs/erp-v6-roadmap.md "The user's list of
// 2026-12-15", item 3, Customer Relations item 11). The PDF: the headline
// figures, then what's to approve, what's approved and waiting to be paid,
// what's expected on open deals, what was paid (the last 12 months by
// default), and every partner with its agreement and due diligence. The CSV
// holds the commissions or the partners. Access is the Partners tab's own
// (View on Sales), and every download is logged as data access by the
// Reports route.

const PAID_SCOPES = ["year", "all", "none"] as const;
type PaidScope = (typeof PAID_SCOPES)[number];
const CSV_VIEWS = ["commissions", "partners"] as const;
type CsvView = (typeof CSV_VIEWS)[number];

// OMR first, then the others by code; never added across currencies.
function amounts(m: CommissionMoney): string {
  const keys = Object.keys(m).sort((a, b) => (a === b ? 0 : a === "OMR" ? -1 : b === "OMR" ? 1 : a.localeCompare(b)));
  return keys.length === 0 ? "—" : keys.map((c) => formatMoney(m[c], c)).join(" · ");
}

function commissionRow(c: CrmCommissionRow): ReportRow {
  const status = commissionStatus(c);
  const { amount, currency } = commissionAmount(c, { value: c.value, currency: c.deal_currency });
  return {
    id: c.id,
    partner: c.partner_name,
    kind: CRM_PARTNER_KIND_LABELS[c.partner_kind],
    deal: c.opportunity_name,
    customer: c.customer_name,
    stage: CRM_STAGE_LABELS[c.stage],
    status: CRM_COMMISSION_STATUS_LABELS[status],
    terms: c.approved_at ? "Approved amount" : termsLabel(c),
    deal_value: roundMoney(Number(c.value) || 0, c.deal_currency),
    deal_currency: c.deal_currency,
    amount: status === "lost" ? 0 : roundMoney(amount, currency),
    currency,
    won_on: c.stage === "won" ? c.closed_on : null,
    customer_paid: c.customer_paid ? "yes" : "no",
    approved_by: c.approved_by_name ?? "",
    approved_on: c.approved_at ? new Date(c.approved_at).toISOString().slice(0, 10) : null,
    paid_on: c.paid_on,
    reference: c.paid_reference,
  };
}

const PDF_COLUMNS: ReportColumn[] = [
  { key: "partner", header: "Partner", type: "text", width: 1.6 },
  { key: "deal", header: "Deal", type: "text", width: 1.7 },
  { key: "customer", header: "Customer", type: "text", width: 1.5 },
  { key: "terms", header: "Terms", type: "text", width: 1.5 },
  { key: "won_on", header: "Won", type: "date", width: 0.9 },
  { key: "customer_paid", header: "Customer paid", type: "text", width: 0.8 },
  { key: "amount", header: "Commission", type: "money", currencyKey: "currency", width: 1.3 },
];

const byStatus = (rows: CrmCommissionRow[], statuses: CrmCommissionStatus[]) => rows.filter((c) => statuses.includes(commissionStatus(c)));

export const crmCommissionReport: ReportDefinition = {
  catalog: {
    key: "crm_commission",
    label: "Partner commission",
    group: "Sales",
    description:
      "Commission owed to agents and referral partners: what's to approve and to pay, what's expected on open deals, what was paid, and every partner with its agreement and due diligence.",
    fields: [
      {
        key: "paid",
        label: "Paid commission",
        type: "select",
        allLabel: "Paid in the last 12 months",
        options: [
          { value: "all", label: "All, however long ago" },
          { value: "none", label: "Leave it out" },
        ],
      },
      {
        key: "view",
        label: "CSV contents",
        type: "select",
        allLabel: "Commissions",
        options: [{ value: "partners", label: "Partners and their agreements" }],
      },
    ],
  },

  // The Partners tab's own rule: anyone who can open Sales.
  async canRun(ctx) {
    return canModule(ctx.session, "sales", "view");
  },

  async build(params) {
    const paidScope: PaidScope = oneOfParam<PaidScope>(params, "paid", "Paid commission", PAID_SCOPES) ?? "year";
    const view: CsvView = oneOfParam<CsvView>(params, "view", "CSV contents", CSV_VIEWS) ?? "commissions";
    const today = todayMuscat();
    const since = crmYearBefore(today);

    const [commissions, partners] = await Promise.all([listCrmCommissions(), listCrmPartners()]);
    const s = commissionSummary(commissions, since);
    const toApprove = byStatus(commissions, ["earned", "due"]);
    const toPay = byStatus(commissions, ["approved"]);
    const expected = byStatus(commissions, ["expected"]);
    const paid = byStatus(commissions, ["paid"]).filter((c) => paidScope === "all" || (paidScope === "year" && (c.paid_on ?? "") >= since));
    const ending = partners.filter((p) => agreementTiming(p, today) === "ending").length;
    const ddPending = partners.filter((p) => p.dd_decision === "pending").length;

    const partnerRows: ReportRow[] = partners.map((p) => ({
      partner: p.name,
      kind: CRM_PARTNER_KIND_LABELS[p.kind],
      territory: p.territories.join(", "),
      customer_types: p.customer_types.length === 0 ? "Any" : p.customer_types.map((t) => CRM_ORG_TYPE_LABELS[t]).join(", "),
      exclusive: p.exclusive ? "yes" : "no",
      terms:
        p.commission_basis === "fixed" && p.commission_amount
          ? `${formatMoney(p.commission_amount, p.commission_currency)} fixed fee`
          : termsLabel({ basis: p.commission_basis, percent: p.commission_percent }),
      starts_on: p.starts_on,
      ends_on: p.ends_on,
      registration_no: p.registration_no,
      due_diligence: CRM_DD_DECISION_SHORT[p.dd_decision],
      owner: p.owner_name ?? "",
    }));

    const sections: ReportSection[] = [
      { kind: "table", heading: "To approve", columns: PDF_COLUMNS, rows: toApprove.map(commissionRow), emptyText: "Nothing to approve." },
      {
        kind: "table",
        heading: "Approved, to pay",
        columns: [
          ...PDF_COLUMNS.slice(0, 3),
          { key: "approved_by", header: "Approved by", type: "text", width: 1.2 },
          { key: "approved_on", header: "Approved", type: "date", width: 0.9 },
          PDF_COLUMNS[PDF_COLUMNS.length - 1],
        ],
        rows: toPay.map(commissionRow),
        emptyText: "Nothing waiting to be paid.",
      },
      {
        kind: "table",
        heading: "Expected on open deals",
        columns: [
          ...PDF_COLUMNS.slice(0, 3),
          { key: "stage", header: "Stage", type: "text", width: 1.1 },
          { key: "terms", header: "Terms", type: "text", width: 1.5 },
          { key: "amount", header: "If won", type: "money", currencyKey: "currency", width: 1.3 },
        ],
        rows: expected.map(commissionRow),
        emptyText: "No partner on an open deal.",
      },
    ];
    if (paidScope !== "none") {
      sections.push({
        kind: "table",
        heading: paidScope === "all" ? "Paid" : `Paid since ${formatDateOnly(since)}`,
        columns: [
          { key: "paid_on", header: "Paid", type: "date", width: 0.9 },
          ...PDF_COLUMNS.slice(0, 3),
          { key: "reference", header: "Reference", type: "text", width: 1.3 },
          PDF_COLUMNS[PDF_COLUMNS.length - 1],
        ],
        rows: paid.map(commissionRow),
        emptyText: "None paid.",
      });
    }
    sections.push({
      kind: "table",
      heading: "Partners and their agreements",
      columns: [
        { key: "partner", header: "Partner", type: "text", width: 1.6 },
        { key: "kind", header: "Kind", type: "text", width: 1.1 },
        { key: "territory", header: "Territory", type: "text", width: 1.4 },
        { key: "terms", header: "Usual commission", type: "text", width: 1.5 },
        { key: "ends_on", header: "Ends", type: "date", width: 0.9 },
        { key: "due_diligence", header: "Due diligence", type: "text", width: 0.9 },
        { key: "owner", header: "Owner", type: "text", width: 1.1 },
      ],
      rows: partnerRows,
      emptyText: "No partner agreements.",
    });

    let csv: ReportTable;
    if (view === "partners") {
      csv = {
        kind: "table",
        columns: [
          { key: "partner", header: "Partner", type: "text" },
          { key: "kind", header: "Kind", type: "text" },
          { key: "territory", header: "Territory", type: "text" },
          { key: "customer_types", header: "Customer types", type: "text" },
          { key: "exclusive", header: "Exclusive", type: "text" },
          { key: "terms", header: "Usual commission", type: "text" },
          { key: "starts_on", header: "Starts", type: "date" },
          { key: "ends_on", header: "Ends", type: "date" },
          { key: "registration_no", header: "Agency registration no.", type: "text" },
          { key: "due_diligence", header: "Due diligence", type: "text" },
          { key: "owner", header: "Account owner", type: "text" },
        ],
        rows: partnerRows,
      };
    } else {
      csv = {
        kind: "table",
        columns: [
          { key: "id", header: "ID", type: "integer" },
          { key: "partner", header: "Partner", type: "text" },
          { key: "kind", header: "Kind", type: "text" },
          { key: "deal", header: "Deal", type: "text" },
          { key: "customer", header: "Customer", type: "text" },
          { key: "stage", header: "Stage", type: "text" },
          { key: "status", header: "Status", type: "text" },
          { key: "terms", header: "Terms", type: "text" },
          { key: "deal_value", header: "Deal value", type: "money", currencyKey: "deal_currency" },
          { key: "deal_currency", header: "Deal currency", type: "text" },
          { key: "amount", header: "Commission", type: "money", currencyKey: "currency" },
          { key: "currency", header: "Currency", type: "text" },
          { key: "won_on", header: "Won on", type: "date" },
          { key: "customer_paid", header: "Customer paid", type: "text" },
          { key: "approved_by", header: "Approved by", type: "text" },
          { key: "approved_on", header: "Approved on", type: "date" },
          { key: "paid_on", header: "Paid on", type: "date" },
          { key: "reference", header: "Reference", type: "text" },
        ],
        rows: commissions.map(commissionRow),
      };
    }

    const paidLabel = paidScope === "all" ? "Paid: all" : paidScope === "none" ? "Paid left out" : "Paid: last 12 months";
    return {
      title: "Partner commission",
      subtitle: `As at ${formatDateOnly(today)} · ${paidLabel} · Confidential`,
      filenameBase: `partner-commission-${today}`,
      landscape: true,
      summary: [
        { label: "To approve", value: `${s.toApprove.count}${s.toApprove.count > 0 ? `: ${amounts(s.toApprove.money)}` : ""}` },
        { label: "Approved, to pay", value: `${s.toPay.count}${s.toPay.count > 0 ? `: ${amounts(s.toPay.money)}` : ""}` },
        { label: "Expected on open deals", value: `${s.expected.count}${s.expected.count > 0 ? `: ${amounts(s.expected.money)}` : ""}` },
        { label: "Paid, 12 months", value: `${s.paidSince.count}${s.paidSince.count > 0 ? `: ${amounts(s.paidSince.money)}` : ""}` },
        { label: "Partners with an agreement", value: String(partners.length) },
        { label: "Agreements ending within 60 days", value: String(ending) },
        { label: "Due diligence waiting", value: String(ddPending) },
      ],
      sections,
      csv,
    };
  },
};
