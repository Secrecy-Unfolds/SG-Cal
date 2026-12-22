// Customer Relations (Sales & CRM, 0.5.113; docs/erp-v6-roadmap.md "The
// user's list of 2026-12-15", item 3): the client-safe labels, choices and
// input checks. The data layer is lib/crm.ts.
import { roundMoney, thousandths } from "@/lib/moneyPrecision";
import { vatAmountFor } from "@/lib/accountingDisplay";
import { VAT_TYPES, vatRateFor, type VatType } from "@/lib/invoicesDisplay";

export const CRM_ORG_TYPES = ["navy", "coast_guard", "port_authority", "government", "commercial", "partner", "other"] as const;
export type CrmOrgType = (typeof CRM_ORG_TYPES)[number];
export const CRM_ORG_TYPE_LABELS: Record<CrmOrgType, string> = {
  navy: "Navy",
  coast_guard: "Coast guard",
  port_authority: "Port / maritime authority",
  government: "Other government",
  commercial: "Commercial",
  partner: "Partner",
  other: "Other",
};

export const CRM_STATUSES = ["prospect", "active", "former", "lost"] as const;
export type CrmStatus = (typeof CRM_STATUSES)[number];
export const CRM_STATUS_LABELS: Record<CrmStatus, string> = {
  prospect: "Prospect",
  active: "Customer",
  former: "Former customer",
  lost: "Lost",
};
export const CRM_STATUS_BADGE: Record<CrmStatus, string> = {
  prospect: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
  active: "bg-green-500/15 text-green-700 dark:text-green-300",
  former: "bg-black/5 dark:bg-white/10 text-black/60 dark:text-white/60",
  lost: "bg-red-500/10 text-red-700 dark:text-red-300",
};

export const CRM_DECISION_ROLES = ["decision_maker", "influencer", "technical", "user", "procurement", "other"] as const;
export type CrmDecisionRole = (typeof CRM_DECISION_ROLES)[number];
export const CRM_DECISION_ROLE_LABELS: Record<CrmDecisionRole, string> = {
  decision_maker: "Decision maker",
  influencer: "Influencer",
  technical: "Technical evaluator",
  user: "User / operator",
  procurement: "Procurement",
  other: "Other",
};

export function isCrmOrgType(v: unknown): v is CrmOrgType {
  return CRM_ORG_TYPES.includes(v as CrmOrgType);
}
export function isCrmStatus(v: unknown): v is CrmStatus {
  return CRM_STATUSES.includes(v as CrmStatus);
}
export function isCrmDecisionRole(v: unknown): v is CrmDecisionRole {
  return CRM_DECISION_ROLES.includes(v as CrmDecisionRole);
}

// ---- Inputs ----

export type CrmAccountInput = {
  name: string;
  orgType: CrmOrgType;
  status: CrmStatus;
  country: string;
  ownerId: number | null;
  // the customers row's own fields (Accounting sees these once handed over)
  contact: string;
  email: string;
  address: string;
  vatin: string;
  // the profile's
  phone: string;
  website: string;
  notes: string;
};

export type CrmContactInput = {
  name: string;
  title: string;
  decisionRole: CrmDecisionRole;
  email: string;
  phone: string;
  notes: string;
  isPrimary: boolean;
};

function text(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function parseCrmAccountInput(body: unknown): { error: string } | { input: CrmAccountInput } {
  const b = (body ?? {}) as Record<string, unknown>;
  const name = text(b.name, 200);
  if (!name) return { error: "Name is required" };
  if (!isCrmOrgType(b.orgType)) return { error: "Choose the type" };
  if (!isCrmStatus(b.status)) return { error: "Choose the status" };
  const email = text(b.email, 200);
  if (email && !EMAIL.test(email)) return { error: "That email doesn't look right" };
  // The same rule as Accounting's customer form (lib/settings.ts normalizeVatin).
  const vatin = text(b.vatin, 100).toUpperCase();
  if (vatin.length > 30 || !/^[A-Z0-9 -]*$/.test(vatin)) {
    return { error: "The VAT number can have letters, digits, spaces and hyphens, up to 30" };
  }
  const ownerId = b.ownerId === null || b.ownerId === undefined || b.ownerId === "" ? null : Number(b.ownerId);
  if (ownerId !== null && (!Number.isInteger(ownerId) || ownerId <= 0)) return { error: "Choose the owner again" };
  return {
    input: {
      name,
      orgType: b.orgType,
      status: b.status,
      country: text(b.country, 100),
      ownerId,
      contact: text(b.contact, 200),
      email,
      address: text(b.address, 500),
      vatin,
      phone: text(b.phone, 60),
      website: text(b.website, 300),
      notes: text(b.notes, 4000),
    },
  };
}

export function parseCrmContactInput(body: unknown): { error: string } | { input: CrmContactInput } {
  const b = (body ?? {}) as Record<string, unknown>;
  const name = text(b.name, 200);
  if (!name) return { error: "Name is required" };
  const decisionRole = b.decisionRole === undefined || b.decisionRole === "" ? "other" : b.decisionRole;
  if (!isCrmDecisionRole(decisionRole)) return { error: "Choose the role in the decision" };
  const email = text(b.email, 200);
  if (email && !EMAIL.test(email)) return { error: "That email doesn't look right" };
  return {
    input: {
      name,
      title: text(b.title, 200),
      decisionRole,
      email,
      phone: text(b.phone, 60),
      notes: text(b.notes, 2000),
      isPrimary: b.isPrimary === true,
    },
  };
}

// ---- The opportunity pipeline (0.5.114, part 2) ----

export const CRM_STAGES = ["identified", "qualified", "proposal", "negotiation", "won", "lost", "on_hold"] as const;
export type CrmStage = (typeof CRM_STAGES)[number];
export const CRM_STAGE_LABELS: Record<CrmStage, string> = {
  identified: "Identified",
  qualified: "Qualified",
  proposal: "Proposal / Tender",
  negotiation: "Negotiation",
  won: "Won",
  lost: "Lost",
  on_hold: "On hold",
};
export const CRM_STAGE_BADGE: Record<CrmStage, string> = {
  identified: "bg-black/5 dark:bg-white/10 text-black/70 dark:text-white/70",
  qualified: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
  proposal: "bg-blue-500/15 text-blue-700 dark:text-blue-300",
  negotiation: "bg-violet-500/15 text-violet-700 dark:text-violet-300",
  won: "bg-green-500/15 text-green-700 dark:text-green-300",
  lost: "bg-red-500/10 text-red-700 dark:text-red-300",
  on_hold: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
};
// The board's columns, in order: the open stages, then On hold.
export const CRM_BOARD_STAGES: CrmStage[] = ["identified", "qualified", "proposal", "negotiation", "on_hold"];
export const CRM_CLOSED_STAGES: CrmStage[] = ["won", "lost"];
// What the probability starts at when a deal reaches a stage (editable).
// On hold keeps whatever it had.
export const CRM_STAGE_PROBABILITY: Record<Exclude<CrmStage, "on_hold">, number> = {
  identified: 10,
  qualified: 25,
  proposal: 50,
  negotiation: 75,
  won: 100,
  lost: 0,
};

export const CRM_SOURCES = ["direct", "tender", "referral", "exhibition", "partner", "other"] as const;
export type CrmSource = (typeof CRM_SOURCES)[number];
export const CRM_SOURCE_LABELS: Record<CrmSource, string> = {
  direct: "Direct",
  tender: "Tender",
  referral: "Referral",
  exhibition: "Exhibition",
  partner: "Partner",
  other: "Other",
};

export function isCrmStage(v: unknown): v is CrmStage {
  return CRM_STAGES.includes(v as CrmStage);
}
export function isCrmSource(v: unknown): v is CrmSource {
  return CRM_SOURCES.includes(v as CrmSource);
}

// The probability a deal moving to `stage` gets: the stage's default,
// except On hold, which keeps the current one.
export function probabilityForStage(stage: CrmStage, current: number): number {
  return stage === "on_hold" ? current : CRM_STAGE_PROBABILITY[stage];
}

export type CrmOpportunityInput = {
  customerId: number;
  name: string;
  offering: string;
  stage: CrmStage;
  value: number;
  currency: string;
  probability: number;
  expectedCloseOn: string | null;
  ownerId: number | null;
  source: CrmSource;
  lostReason: string;
  notes: string;
};

export function parseCrmOpportunityInput(body: unknown): { error: string } | { input: CrmOpportunityInput } {
  const b = (body ?? {}) as Record<string, unknown>;
  const customerId = Number(b.customerId);
  if (!Number.isInteger(customerId) || customerId <= 0) return { error: "Choose the customer" };
  const name = text(b.name, 200);
  if (!name) return { error: "Name is required" };
  if (!isCrmStage(b.stage)) return { error: "Choose the stage" };
  const stage = b.stage;
  const value = b.value === "" || b.value === null || b.value === undefined ? 0 : Number(b.value);
  if (!Number.isFinite(value) || value < 0) return { error: "The value can't be negative" };
  const currency = text(b.currency, 10).toUpperCase() || "OMR";
  if (!/^[A-Z]{3}$/.test(currency)) return { error: "The currency is a 3-letter code, e.g. OMR" };
  const probability =
    b.probability === "" || b.probability === null || b.probability === undefined
      ? probabilityForStage(stage, 10)
      : Number(b.probability);
  if (!Number.isInteger(probability) || probability < 0 || probability > 100) return { error: "Probability is a whole number from 0 to 100" };
  const close = typeof b.expectedCloseOn === "string" ? b.expectedCloseOn.trim() : "";
  if (close && !/^\d{4}-\d{2}-\d{2}$/.test(close)) return { error: "Choose the expected close date again" };
  const ownerId = b.ownerId === null || b.ownerId === undefined || b.ownerId === "" ? null : Number(b.ownerId);
  if (ownerId !== null && (!Number.isInteger(ownerId) || ownerId <= 0)) return { error: "Choose the owner again" };
  const source = b.source === undefined || b.source === "" ? "direct" : b.source;
  if (!isCrmSource(source)) return { error: "Choose where it came from" };
  const lostReason = text(b.lostReason, 1000);
  if (stage === "lost" && !lostReason) return { error: "Say why it was lost" };
  return {
    input: {
      customerId,
      name,
      offering: text(b.offering, 1000),
      stage,
      value,
      currency,
      probability,
      expectedCloseOn: close || null,
      ownerId,
      source,
      lostReason: stage === "lost" ? lostReason : "",
      notes: text(b.notes, 4000),
    },
  };
}

// value × probability, to the currency's decimals (3 for OMR).
export function weightedValue(value: number, probability: number): number {
  return Math.round(value * probability * 10) / 1000;
}

// Per stage: how many, and the value and weighted value per currency
// (never added across currencies). The board's column headers.
export type StageTotal = { count: number; byCurrency: Record<string, { value: number; weighted: number }> };

export function stageTotals(rows: { stage: CrmStage; value: number | string; currency: string; probability: number }[]): Record<CrmStage, StageTotal> {
  const out = Object.fromEntries(CRM_STAGES.map((s) => [s, { count: 0, byCurrency: {} }])) as Record<CrmStage, StageTotal>;
  for (const r of rows) {
    const t = out[r.stage];
    t.count += 1;
    const v = Number(r.value) || 0;
    const c = (t.byCurrency[r.currency] ??= { value: 0, weighted: 0 });
    c.value = Math.round((c.value + v) * 1000) / 1000;
    c.weighted = Math.round((c.weighted + weightedValue(v, r.probability)) * 1000) / 1000;
  }
  return out;
}

// ---- Activities and follow-ups (0.5.115, part 3) ----

export const CRM_ACTIVITY_KINDS = ["meeting", "call", "email", "demo", "site_visit", "exhibition", "other"] as const;
export type CrmActivityKind = (typeof CRM_ACTIVITY_KINDS)[number];
export const CRM_ACTIVITY_KIND_LABELS: Record<CrmActivityKind, string> = {
  meeting: "Meeting",
  call: "Call",
  email: "Email",
  demo: "Demo",
  site_visit: "Site visit",
  exhibition: "Exhibition",
  other: "Note",
};
// The kinds that happen at a set time with people there: they have a
// length and a future one can go on the Calendar.
export const CRM_TIMED_KINDS: readonly CrmActivityKind[] = ["meeting", "call", "demo", "site_visit"];

export function isCrmActivityKind(v: unknown): v is CrmActivityKind {
  return CRM_ACTIVITY_KINDS.includes(v as CrmActivityKind);
}

export type CrmActivityInput = {
  kind: CrmActivityKind;
  // "YYYY-MM-DD" and "HH:MM", Muscat time
  date: string;
  time: string;
  durationMinutes: number | null;
  subject: string;
  notes: string;
  nextStep: string;
  followUpOn: string | null;
  opportunityId: number | null;
  userIds: number[];
  contactIds: number[];
  onCalendar: boolean;
};

function idList(value: unknown): number[] | null {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) return null;
  const ids = value.map((v) => Number(v));
  if (ids.some((n) => !Number.isInteger(n) || n <= 0)) return null;
  return Array.from(new Set(ids));
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function parseCrmActivityInput(body: unknown): { error: string } | { input: CrmActivityInput } {
  const b = (body ?? {}) as Record<string, unknown>;
  if (!isCrmActivityKind(b.kind)) return { error: "Choose what kind of contact it was" };
  const kind = b.kind;
  const date = text(b.date, 10);
  if (!ISO_DATE.test(date)) return { error: "Choose the date" };
  const time = text(b.time, 5);
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return { error: "Choose the time" };
  const subject = text(b.subject, 400);
  if (!subject) return { error: "Say what it was about" };
  if (subject.length > 200) return { error: "Keep what it was about under 200 characters" };
  const notes = typeof b.notes === "string" ? b.notes.trim() : "";
  if (notes.length > 10000) return { error: "Keep the notes under 10,000 characters" };
  const nextStep = typeof b.nextStep === "string" ? b.nextStep.trim() : "";
  if (nextStep.length > 500) return { error: "Keep the next step under 500 characters" };
  const followUpOn = text(b.followUpOn, 10);
  if (followUpOn && !ISO_DATE.test(followUpOn)) return { error: "The follow-up date isn't a valid date" };
  let durationMinutes: number | null = null;
  if (CRM_TIMED_KINDS.includes(kind)) {
    const d = b.durationMinutes === undefined || b.durationMinutes === null || b.durationMinutes === "" ? 60 : Number(b.durationMinutes);
    if (!Number.isInteger(d) || d < 5 || d > 1440) return { error: "The length is 5 minutes to 24 hours" };
    durationMinutes = d;
  }
  const opportunityId =
    b.opportunityId === undefined || b.opportunityId === null || b.opportunityId === "" ? null : Number(b.opportunityId);
  if (opportunityId !== null && (!Number.isInteger(opportunityId) || opportunityId <= 0)) return { error: "Choose the opportunity again" };
  const userIds = idList(b.userIds);
  const contactIds = idList(b.contactIds);
  if (!userIds || !contactIds) return { error: "Choose the people from the lists" };
  const onCalendar = b.onCalendar === true && CRM_TIMED_KINDS.includes(kind);
  if (onCalendar && userIds.length === 0) return { error: "Choose who from our side attends, to put it on the Calendar" };
  return {
    input: {
      kind,
      date,
      time,
      durationMinutes,
      subject,
      notes,
      nextStep,
      followUpOn: followUpOn || null,
      opportunityId,
      userIds,
      contactIds,
      onCalendar,
    },
  };
}

// The Calendar meeting's title: what kind, with whom. The notes stay in Sales.
export function crmCalendarTitle(kind: CrmActivityKind, customerName: string): string {
  return `${CRM_ACTIVITY_KIND_LABELS[kind]} with ${customerName}`;
}

// ---- Tenders: bid / no-bid (0.5.116, item 4) ----

// Who usually issues a tender in Oman (suggestions; any text is fine): the
// Tender Board's Esnad platform, and the bodies that run their own boards.
export const CRM_ISSUING_BODIES = [
  "Tender Board (Esnad)",
  "Ministry of Defence tender board",
  "Royal Oman Police tender board",
  "Diwan of Royal Court tender board",
  "Petroleum Development Oman (PDO)",
];

export const CRM_BID_DECISIONS = ["pending", "bid", "no_bid"] as const;
export type CrmBidDecision = (typeof CRM_BID_DECISIONS)[number];
export const CRM_BID_DECISION_LABELS: Record<CrmBidDecision, string> = {
  pending: "Not decided",
  bid: "Bid",
  no_bid: "No bid",
};
export const CRM_BID_DECISION_BADGE: Record<CrmBidDecision, string> = {
  pending: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
  bid: "bg-green-500/15 text-green-700 dark:text-green-300",
  no_bid: "bg-red-500/10 text-red-700 dark:text-red-300",
};

export function isCrmBidDecision(v: unknown): v is CrmBidDecision {
  return CRM_BID_DECISIONS.includes(v as CrmBidDecision);
}

// The scorecard: each 1 (poor for us) to 5 (good for us).
export const CRM_BID_CRITERIA = [
  { key: "fit", label: "Capability fit", hint: "How well our product meets what they ask for" },
  { key: "competition", label: "Competition", hint: "5 = few or weak competitors, or we're favoured" },
  { key: "cost", label: "Cost to bid", hint: "5 = cheap and quick to prepare (bond, samples, documents)" },
  { key: "strategic", label: "Strategic value", hint: "5 = a key customer, a reference, or a door to more" },
] as const;
export type CrmBidCriterion = (typeof CRM_BID_CRITERIA)[number]["key"];
export type CrmBidScores = Record<CrmBidCriterion, number | null>;

// The total out of 20 once all four are scored, and what it suggests. Only
// a guide: the decision is the approver's.
export function bidScoreSummary(scores: CrmBidScores): { total: number; suggestion: string } | null {
  const values = CRM_BID_CRITERIA.map((c) => scores[c.key]);
  if (values.some((v) => v === null)) return null;
  const total = values.reduce<number>((sum, v) => sum + (v ?? 0), 0);
  const suggestion = total >= 15 ? "Strong case to bid" : total >= 11 ? "Borderline: discuss it" : "Weak: consider no bid";
  return { total, suggestion };
}

export type CrmTenderInput = {
  reference: string;
  issuingBody: string;
  // Muscat date and time, or null
  submissionDate: string | null;
  submissionTime: string;
  clarificationDeadline: string | null;
  bidBondRequired: boolean;
  bidBondAmount: number | null;
  bidBondCurrency: string;
  notes: string;
};

export function parseCrmTenderInput(body: unknown): { error: string } | { input: CrmTenderInput } {
  const b = (body ?? {}) as Record<string, unknown>;
  const submissionDate = text(b.submissionDate, 10);
  if (submissionDate && !ISO_DATE.test(submissionDate)) return { error: "Choose the submission date again" };
  const submissionTime = text(b.submissionTime, 5) || "12:00";
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(submissionTime)) return { error: "Choose the submission time again" };
  const clarification = text(b.clarificationDeadline, 10);
  if (clarification && !ISO_DATE.test(clarification)) return { error: "Choose the clarification deadline again" };
  const bidBondRequired = b.bidBondRequired === true;
  let bidBondAmount: number | null = null;
  if (bidBondRequired && b.bidBondAmount !== undefined && b.bidBondAmount !== null && b.bidBondAmount !== "") {
    bidBondAmount = Number(b.bidBondAmount);
    if (!Number.isFinite(bidBondAmount) || bidBondAmount < 0) return { error: "The bid bond can't be negative" };
  }
  const bidBondCurrency = text(b.bidBondCurrency, 10).toUpperCase() || "OMR";
  if (!/^[A-Z]{3}$/.test(bidBondCurrency)) return { error: "The currency is a 3-letter code, e.g. OMR" };
  return {
    input: {
      reference: text(b.reference, 200),
      issuingBody: text(b.issuingBody, 200),
      submissionDate: submissionDate || null,
      submissionTime,
      clarificationDeadline: clarification || null,
      bidBondRequired,
      bidBondAmount,
      bidBondCurrency,
      notes: text(b.notes, 4000),
    },
  };
}

export type CrmBidDecisionInput = { decision: CrmBidDecision; scores: CrmBidScores; note: string };

// A decision of Bid or No bid needs all four scores; "Not decided" clears it.
export function parseCrmBidDecisionInput(body: unknown): { error: string } | { input: CrmBidDecisionInput } {
  const b = (body ?? {}) as Record<string, unknown>;
  if (!isCrmBidDecision(b.decision)) return { error: "Choose Bid, No bid or Not decided" };
  const raw = (b.scores ?? {}) as Record<string, unknown>;
  const scores = {} as CrmBidScores;
  for (const c of CRM_BID_CRITERIA) {
    const v = raw[c.key];
    if (v === undefined || v === null || v === "") {
      scores[c.key] = null;
      continue;
    }
    const n = Number(v);
    if (!Number.isInteger(n) || n < 1 || n > 5) return { error: `Score ${c.label.toLowerCase()} from 1 to 5` };
    scores[c.key] = n;
  }
  if (b.decision !== "pending" && CRM_BID_CRITERIA.some((c) => scores[c.key] === null)) {
    return { error: "Score all four before deciding" };
  }
  const note = text(b.note, 2000);
  if (b.decision === "no_bid" && !note) return { error: "Say why we're not bidding" };
  return { input: { decision: b.decision, scores, note } };
}

// ---- Quotations (0.5.117, item 5) ----

export const CRM_QUOTE_STATUSES = ["draft", "sent", "accepted", "rejected", "superseded"] as const;
export type CrmQuoteStatus = (typeof CRM_QUOTE_STATUSES)[number];
// What a quotation shows as: a sent one past its validity date is Expired.
export type CrmQuoteShownStatus = CrmQuoteStatus | "expired";
export const CRM_QUOTE_STATUS_LABELS: Record<CrmQuoteShownStatus, string> = {
  draft: "Draft",
  sent: "Sent",
  accepted: "Accepted",
  rejected: "Rejected",
  superseded: "Superseded",
  expired: "Expired",
};
export const CRM_QUOTE_STATUS_BADGE: Record<CrmQuoteShownStatus, string> = {
  draft: "bg-black/5 dark:bg-white/10 text-black/70 dark:text-white/70",
  sent: "bg-blue-500/15 text-blue-700 dark:text-blue-300",
  accepted: "bg-green-500/15 text-green-700 dark:text-green-300",
  rejected: "bg-red-500/10 text-red-700 dark:text-red-300",
  superseded: "bg-black/5 dark:bg-white/10 text-black/40 dark:text-white/40",
  expired: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
};

export function quoteShownStatus(status: CrmQuoteStatus, validUntil: string | null, today: string): CrmQuoteShownStatus {
  return status === "sent" && validUntil !== null && validUntil < today ? "expired" : status;
}

// A quotation number: QT-<opportunity, 5 digits>-<version>.
export function quoteNumber(opportunityId: number, version: number): string {
  return `QT-${String(opportunityId).padStart(5, "0")}-${version}`;
}

// A line: quantity × unit price, less its discount, both rounded to the
// currency; then VAT on what's left, at its VAT type's rate.
export function quoteLineAmounts(
  line: { quantity: number; unitPrice: number; discountPct: number; vatType: VatType },
  currency: string
): { gross: number; discount: number; net: number; vatRate: number; vat: number } {
  const gross = roundMoney(line.quantity * line.unitPrice, currency);
  const discount = roundMoney((gross * line.discountPct) / 100, currency);
  const net = roundMoney(gross - discount, currency);
  const vatRate = vatRateFor(line.vatType);
  return { gross, discount, net, vatRate, vat: vatRate > 0 ? vatAmountFor(net, vatRate, currency) : 0 };
}

export function quoteTotals(
  lines: { quantity: number; unitPrice: number; discountPct: number; vatType: VatType }[],
  currency: string
): { gross: number; discount: number; subtotal: number; vat: number; total: number } {
  let gross = 0;
  let discount = 0;
  let net = 0;
  let vat = 0;
  for (const l of lines) {
    const a = quoteLineAmounts(l, currency);
    gross += thousandths(a.gross);
    discount += thousandths(a.discount);
    net += thousandths(a.net);
    vat += thousandths(a.vat);
  }
  return { gross: gross / 1000, discount: discount / 1000, subtotal: net / 1000, vat: vat / 1000, total: (net + vat) / 1000 };
}

// The unit price a sales order gets from an accepted line: its net amount
// spread over the quantity (orders have no discount column).
export function orderUnitPriceFromQuoteLine(net: number, quantity: number, currency: string): number {
  return roundMoney(net / quantity, currency);
}

export type CrmQuoteLineInput = { description: string; quantity: number; unitPrice: number; discountPct: number; vatType: VatType };
export type CrmQuoteInput = {
  currency: string;
  quoteDate: string;
  validUntil: string | null;
  terms: string;
  notes: string;
  lines: CrmQuoteLineInput[];
};

export function parseCrmQuoteInput(body: unknown): { error: string } | { input: CrmQuoteInput } {
  const b = (body ?? {}) as Record<string, unknown>;
  const currency = text(b.currency, 10).toUpperCase() || "OMR";
  if (!/^[A-Z]{3}$/.test(currency)) return { error: "The currency is a 3-letter code, e.g. OMR" };
  const quoteDate = text(b.quoteDate, 10);
  if (!ISO_DATE.test(quoteDate)) return { error: "Choose the quotation date" };
  const validUntil = text(b.validUntil, 10);
  if (validUntil && !ISO_DATE.test(validUntil)) return { error: "Choose the valid-until date again" };
  if (validUntil && validUntil < quoteDate) return { error: "It can't expire before its own date" };
  const raw = Array.isArray(b.lines) ? b.lines : [];
  if (raw.length === 0) return { error: "Add at least one line" };
  if (raw.length > 200) return { error: "Keep it to 200 lines" };
  const lines: CrmQuoteLineInput[] = [];
  for (const [i, r] of raw.entries()) {
    const l = (r ?? {}) as Record<string, unknown>;
    const n = i + 1;
    const description = text(l.description, 1000);
    if (!description) return { error: `Line ${n} needs a description` };
    const quantity = Number(l.quantity);
    if (!Number.isFinite(quantity) || quantity <= 0) return { error: `Line ${n}: the quantity must be more than zero` };
    if (Math.round(quantity * 100) !== quantity * 100) return { error: `Line ${n}: the quantity can have at most 2 decimals` };
    const unitPrice = Number(l.unitPrice);
    if (!Number.isFinite(unitPrice) || unitPrice < 0) return { error: `Line ${n}: the unit price can't be negative` };
    const discountPct = l.discountPct === undefined || l.discountPct === "" || l.discountPct === null ? 0 : Number(l.discountPct);
    if (!Number.isFinite(discountPct) || discountPct < 0 || discountPct > 100) return { error: `Line ${n}: the discount is 0 to 100%` };
    const vatType = l.vatType === undefined || l.vatType === "" ? "standard" : l.vatType;
    if (!VAT_TYPES.includes(vatType as VatType)) return { error: `Line ${n}: choose the VAT type` };
    lines.push({ description, quantity, unitPrice, discountPct: Math.round(discountPct * 100) / 100, vatType: vatType as VatType });
  }
  return {
    input: { currency, quoteDate, validUntil: validUntil || null, terms: text(b.terms, 4000), notes: text(b.notes, 4000), lines },
  };
}
