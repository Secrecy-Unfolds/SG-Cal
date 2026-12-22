// Customer Relations item 11 (0.5.124, docs/erp-v6-roadmap.md "The user's
// list of 2026-12-15", item 3 → 11): local partners and their commission.
// The client-safe labels, choices, input checks and the working-out (what a
// commission comes to, where it stands, whether a partner may go on a deal,
// when its agreement's renewal is reminded). The data layer is
// lib/crmPartners.ts.
import { CRM_ORG_TYPES, type CrmOrgType, type CrmStage } from "@/lib/crmDisplay";
import { parseAreas } from "@/lib/crmProfileDisplay";
import { roundMoney } from "@/lib/moneyPrecision";

export const CRM_PARTNER_KINDS = ["agent", "referral"] as const;
export type CrmPartnerKind = (typeof CRM_PARTNER_KINDS)[number];
export const CRM_PARTNER_KIND_LABELS: Record<CrmPartnerKind, string> = {
  agent: "Commission agent",
  referral: "Referral partner",
};

export const CRM_COMMISSION_BASES = ["percent", "fixed"] as const;
export type CrmCommissionBasis = (typeof CRM_COMMISSION_BASES)[number];
export const CRM_COMMISSION_BASIS_LABELS: Record<CrmCommissionBasis, string> = {
  percent: "% of the deal's value",
  fixed: "Fixed fee",
};

// The customer types an agreement can cover: every type but Partner itself.
export const CRM_COVERED_TYPES: readonly CrmOrgType[] = CRM_ORG_TYPES.filter((t) => t !== "partner");

// The due diligence a partner needs before it goes on a deal (defence sales:
// an agent is checked for bribery risk before it represents us).
export const CRM_DD_CHECKS = [
  { key: "background", label: "Background check done", hint: "The company, its owners and its reputation" },
  { key: "noOfficials", label: "No links to government officials", hint: "Or any link declared and cleared" },
  { key: "antiBribery", label: "Anti-bribery clause signed", hint: "In the agreement, or a separate declaration" },
] as const;
export type CrmDdCheck = (typeof CRM_DD_CHECKS)[number]["key"];

export const CRM_DD_DECISIONS = ["pending", "approved", "rejected"] as const;
export type CrmDdDecision = (typeof CRM_DD_DECISIONS)[number];
export const CRM_DD_DECISION_LABELS: Record<CrmDdDecision, string> = {
  pending: "Due diligence pending",
  approved: "Due diligence approved",
  rejected: "Due diligence rejected",
};
// In a column already headed "Due diligence".
export const CRM_DD_DECISION_SHORT: Record<CrmDdDecision, string> = { pending: "Pending", approved: "Approved", rejected: "Rejected" };
export const CRM_DD_DECISION_BADGE: Record<CrmDdDecision, string> = {
  pending: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
  approved: "bg-green-500/15 text-green-700 dark:text-green-300",
  rejected: "bg-red-500/10 text-red-700 dark:text-red-300",
};

// Where a commission stands. Expected while the deal is open (or on hold),
// earned once it's Won ("due" when the customer has paid us), then approved
// and paid; none when the deal was lost.
export const CRM_COMMISSION_STATUSES = ["expected", "earned", "due", "approved", "paid", "lost"] as const;
export type CrmCommissionStatus = (typeof CRM_COMMISSION_STATUSES)[number];
export const CRM_COMMISSION_STATUS_LABELS: Record<CrmCommissionStatus, string> = {
  expected: "Expected",
  earned: "Earned",
  due: "Due: customer paid",
  approved: "Approved, to pay",
  paid: "Paid",
  lost: "None: deal lost",
};
export const CRM_COMMISSION_STATUS_BADGE: Record<CrmCommissionStatus, string> = {
  expected: "bg-black/5 dark:bg-white/10 text-black/70 dark:text-white/70",
  earned: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
  due: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
  approved: "bg-violet-500/15 text-violet-700 dark:text-violet-300",
  paid: "bg-green-500/15 text-green-700 dark:text-green-300",
  lost: "bg-red-500/10 text-red-700 dark:text-red-300",
};

// The renewal reminder goes this many days before an agreement ends.
export const CRM_RENEWAL_DAYS = 60;

function text(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function dateOrNull(v: unknown): { value: string | null } | { error: true } {
  const s = typeof v === "string" ? v.trim() : "";
  if (!s) return { value: null };
  if (!ISO_DATE.test(s) || Number.isNaN(Date.parse(`${s}T00:00:00Z`))) return { error: true };
  return { value: s };
}

function isKind(v: unknown): v is CrmPartnerKind {
  return CRM_PARTNER_KINDS.includes(v as CrmPartnerKind);
}
function isBasis(v: unknown): v is CrmCommissionBasis {
  return CRM_COMMISSION_BASES.includes(v as CrmCommissionBasis);
}

// The terms themselves, shared by an agreement's default and a deal's own.
export type CrmCommissionTerms = {
  basis: CrmCommissionBasis;
  // percent: of the deal's value before VAT, up to 3 decimals
  percent: number | null;
  // fixed: the fee and its currency
  amount: number | null;
  currency: string;
};

function parseTerms(b: Record<string, unknown>, fallbackCurrency: string): { error: string } | { terms: CrmCommissionTerms } {
  const basis = b.basis === undefined || b.basis === "" ? "percent" : b.basis;
  if (!isBasis(basis)) return { error: "Choose how the commission is worked out" };
  const currency = text(b.currency, 10).toUpperCase() || fallbackCurrency;
  if (!/^[A-Z]{3}$/.test(currency)) return { error: "The currency is a 3-letter code, e.g. OMR" };
  if (basis === "percent") {
    const percent = Number(b.percent);
    if (b.percent === "" || b.percent === null || b.percent === undefined || !Number.isFinite(percent) || percent <= 0 || percent > 100) {
      return { error: "The commission is a % above 0 and up to 100" };
    }
    if (Math.abs(Math.round(percent * 1000) - percent * 1000) > 1e-6) {
      return { error: "The % can have up to 3 decimals" };
    }
    return { terms: { basis, percent, amount: null, currency } };
  }
  const amount = Number(b.amount);
  if (b.amount === "" || b.amount === null || b.amount === undefined || !Number.isFinite(amount) || amount <= 0) {
    return { error: "Enter the fixed fee (more than 0)" };
  }
  return { terms: { basis, percent: null, amount, currency } };
}

// ---- The agreement ----

export type CrmPartnerInput = CrmCommissionTerms & {
  kind: CrmPartnerKind;
  territories: string[];
  customerTypes: CrmOrgType[];
  exclusive: boolean;
  startsOn: string | null;
  endsOn: string | null;
  registrationNo: string;
  notes: string;
};

export function parseCrmPartnerInput(body: unknown): { error: string } | { input: CrmPartnerInput } {
  const b = (body ?? {}) as Record<string, unknown>;
  const kind = b.kind === undefined || b.kind === "" ? "agent" : b.kind;
  if (!isKind(kind)) return { error: "Choose the kind of partner" };
  const rawTypes = Array.isArray(b.customerTypes) ? b.customerTypes : [];
  if (rawTypes.some((t) => !CRM_COVERED_TYPES.includes(t as CrmOrgType))) return { error: "Choose the customer types again" };
  const customerTypes = CRM_COVERED_TYPES.filter((t) => rawTypes.includes(t));
  const terms = parseTerms(b, "OMR");
  if ("error" in terms) return terms;
  const starts = dateOrNull(b.startsOn);
  if ("error" in starts) return { error: "Choose the start date again" };
  const ends = dateOrNull(b.endsOn);
  if ("error" in ends) return { error: "Choose the end date again" };
  if (starts.value && ends.value && ends.value < starts.value) return { error: "The agreement can't end before it starts" };
  return {
    input: {
      kind,
      territories: parseAreas(b.territories),
      customerTypes,
      exclusive: b.exclusive === true,
      ...terms.terms,
      startsOn: starts.value,
      endsOn: ends.value,
      registrationNo: text(b.registrationNo, 100),
      notes: text(b.notes, 4000),
    },
  };
}

export type CrmDueDiligenceInput = { background: boolean; noOfficials: boolean; antiBribery: boolean; notes: string };

export function parseCrmDueDiligenceInput(body: unknown): CrmDueDiligenceInput {
  const b = (body ?? {}) as Record<string, unknown>;
  return {
    background: b.background === true,
    noOfficials: b.noOfficials === true,
    antiBribery: b.antiBribery === true,
    notes: text(b.notes, 4000),
  };
}

export function allChecksDone(p: { dd_background: boolean; dd_no_officials: boolean; dd_anti_bribery: boolean }): boolean {
  return p.dd_background && p.dd_no_officials && p.dd_anti_bribery;
}

export type CrmDdDecisionInput = { decision: "approved" | "rejected"; note: string };

export function parseCrmDdDecisionInput(body: unknown): { error: string } | { input: CrmDdDecisionInput } {
  const b = (body ?? {}) as Record<string, unknown>;
  if (b.decision !== "approved" && b.decision !== "rejected") return { error: "Choose Approve or Reject" };
  const note = text(b.note, 2000);
  if (b.decision === "rejected" && !note) return { error: "Say why it's rejected" };
  return { input: { decision: b.decision, note } };
}

// ---- A partner on a deal ----

export type CrmCommissionInput = CrmCommissionTerms & { partnerId: number | null; notes: string };

// `dealCurrency` is the fallback for a fixed fee's currency. The partner is
// required when adding, not when editing (it can't change).
export function parseCrmCommissionInput(body: unknown, dealCurrency: string, needPartner: boolean): { error: string } | { input: CrmCommissionInput } {
  const b = (body ?? {}) as Record<string, unknown>;
  let partnerId: number | null = null;
  if (needPartner) {
    partnerId = Number(b.partnerId);
    if (!Number.isInteger(partnerId) || partnerId <= 0) return { error: "Choose the partner" };
  }
  const terms = parseTerms(b, dealCurrency);
  if ("error" in terms) return terms;
  return { input: { partnerId, ...terms.terms, notes: text(b.notes, 2000) } };
}

export type CrmCommissionPaidInput = { paidOn: string; reference: string };

// Paid on a day up to today (Muscat), with the bank or cash reference.
export function parseCrmCommissionPaidInput(body: unknown, today: string): { error: string } | { input: CrmCommissionPaidInput } {
  const b = (body ?? {}) as Record<string, unknown>;
  const paidOn = dateOrNull(b.paidOn);
  if ("error" in paidOn || !paidOn.value) return { error: "Choose the date it was paid" };
  if (paidOn.value > today) return { error: "The payment date can't be in the future" };
  return { input: { paidOn: paidOn.value, reference: text(b.reference, 200) } };
}

// ---- The working-out ----

type CommissionLike = {
  basis: CrmCommissionBasis;
  percent: string | number | null;
  fixed_amount: string | number | null;
  currency: string;
  approved_amount?: string | number | null;
  approved_currency?: string | null;
  approved_at?: Date | string | null;
};

// What the commission comes to: the approved amount once approved, else a
// % of the deal's value (before VAT) in its currency, or the fixed fee.
export function commissionAmount(c: CommissionLike, deal: { value: string | number; currency: string }): { amount: number; currency: string } {
  if (c.approved_at && c.approved_amount !== null && c.approved_amount !== undefined && c.approved_currency) {
    return { amount: Number(c.approved_amount) || 0, currency: c.approved_currency };
  }
  if (c.basis === "fixed") return { amount: roundMoney(Number(c.fixed_amount) || 0, c.currency), currency: c.currency };
  const value = Number(deal.value) || 0;
  const pct = Number(c.percent) || 0;
  return { amount: roundMoney((value * pct) / 100, deal.currency), currency: deal.currency };
}

// "12.5% of the deal's value" / "Fixed fee".
export function termsLabel(t: { basis: CrmCommissionBasis; percent: string | number | null }): string {
  if (t.basis === "fixed") return "Fixed fee";
  const pct = Number(t.percent);
  return `${Number.isFinite(pct) ? Number(pct.toFixed(3)) : "?"}% of the deal's value`;
}

export function commissionStatus(c: {
  stage: CrmStage;
  customer_paid: boolean;
  approved_at: Date | string | null;
  paid_on: string | null;
}): CrmCommissionStatus {
  if (c.paid_on) return "paid";
  if (c.approved_at) return "approved";
  if (c.stage === "won") return c.customer_paid ? "due" : "earned";
  if (c.stage === "lost") return "lost";
  return "expected";
}

// Owed: earned (or due) but not yet approved, and approved but not paid.
export const CRM_OWED_STATUSES: readonly CrmCommissionStatus[] = ["earned", "due", "approved"];

const addDays = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

export type AgreementTiming = "not_started" | "active" | "ending" | "ended" | "open_ended";

// Where an agreement stands today: ending = within the renewal window.
export function agreementTiming(p: { starts_on: string | null; ends_on: string | null }, today: string): AgreementTiming {
  if (p.ends_on && p.ends_on < today) return "ended";
  if (p.starts_on && p.starts_on > today) return "not_started";
  if (!p.ends_on) return "open_ended";
  return p.ends_on <= addDays(today, CRM_RENEWAL_DAYS) ? "ending" : "active";
}

export function daysUntil(iso: string, today: string): number {
  return Math.round((Date.parse(`${iso}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

// Whether a partner can go on a deal now, and if not, why: its due
// diligence must be approved and its agreement not ended.
export function partnerEligibility(
  p: { dd_decision: CrmDdDecision; ends_on: string | null },
  today: string
): { ok: true } | { ok: false; reason: string } {
  if (p.dd_decision !== "approved") {
    return { ok: false, reason: p.dd_decision === "rejected" ? "Its due diligence was rejected" : "Its due diligence isn't approved yet" };
  }
  if (p.ends_on && p.ends_on < today) return { ok: false, reason: "Its agreement has ended" };
  return { ok: true };
}

// Why a partner may not fit this customer (shown, never blocking): a
// country outside its territory, or a customer type it doesn't cover.
export function coverageWarnings(
  p: { territories: string[]; customer_types: string[] },
  customer: { country: string; org_type: CrmOrgType }
): string[] {
  const out: string[] = [];
  const country = customer.country.trim().toLowerCase();
  if (p.territories.length > 0 && country && !p.territories.some((t) => t.trim().toLowerCase() === country)) {
    out.push(`${customer.country} isn't in its territory (${p.territories.join(", ")})`);
  }
  if (p.customer_types.length > 0 && customer.org_type !== "partner" && !p.customer_types.includes(customer.org_type)) {
    out.push("It doesn't cover this type of customer");
  }
  return out;
}

// The end date to remind about today, or null: from 60 days before the
// agreement ends up to that day, once per end date.
export function renewalReminderDue(endsOn: string | null, today: string, remindedFor: string | null): string | null {
  if (!endsOn || endsOn < today) return null;
  if (addDays(today, CRM_RENEWAL_DAYS) < endsOn) return null;
  return remindedFor === endsOn ? null : endsOn;
}

// Totals per currency (never added across currencies).
export type CommissionMoney = Record<string, number>;

export function addTo(m: CommissionMoney, currency: string, amount: number): void {
  m[currency] = Math.round(((m[currency] ?? 0) + amount) * 1000) / 1000;
}

export type CommissionSummaryRow = CommissionLike & {
  stage: CrmStage;
  value: string | number;
  deal_currency: string;
  customer_paid: boolean;
  approved_at: Date | string | null;
  paid_on: string | null;
};

export type CommissionSummary = {
  expected: { count: number; money: CommissionMoney };
  toApprove: { count: number; money: CommissionMoney; due: number };
  toPay: { count: number; money: CommissionMoney };
  paidSince: { count: number; money: CommissionMoney };
};

// The figures for the dashboard, the Partners tab and the report. "Paid
// since" counts payments on or after `since`.
export function commissionSummary(rows: CommissionSummaryRow[], since: string): CommissionSummary {
  const out: CommissionSummary = {
    expected: { count: 0, money: {} },
    toApprove: { count: 0, money: {}, due: 0 },
    toPay: { count: 0, money: {} },
    paidSince: { count: 0, money: {} },
  };
  for (const r of rows) {
    const status = commissionStatus(r);
    const { amount, currency } = commissionAmount(r, { value: r.value, currency: r.deal_currency });
    if (status === "expected") {
      out.expected.count += 1;
      addTo(out.expected.money, currency, amount);
    } else if (status === "earned" || status === "due") {
      out.toApprove.count += 1;
      if (status === "due") out.toApprove.due += 1;
      addTo(out.toApprove.money, currency, amount);
    } else if (status === "approved") {
      out.toPay.count += 1;
      addTo(out.toPay.money, currency, amount);
    } else if (status === "paid" && r.paid_on && r.paid_on >= since) {
      out.paidSince.count += 1;
      addTo(out.paidSince.money, currency, amount);
    }
  }
  return out;
}

// The Sales Dashboard's "Partner commission" panel: the commission figures,
// and how many agreements end within 60 days and how many partners wait for
// a due-diligence decision.
export type PartnerDashboardFigures = {
  summary: CommissionSummary;
  since: string;
  partners: number;
  ending: number;
  ddPending: number;
};

export function partnerDashboardFigures(
  partners: { starts_on: string | null; ends_on: string | null; dd_decision: CrmDdDecision }[],
  commissions: CommissionSummaryRow[],
  today: string,
  since: string
): PartnerDashboardFigures {
  return {
    summary: commissionSummary(commissions, since),
    since,
    partners: partners.length,
    ending: partners.filter((p) => agreementTiming(p, today) === "ending").length,
    ddPending: partners.filter((p) => p.dd_decision === "pending").length,
  };
}
