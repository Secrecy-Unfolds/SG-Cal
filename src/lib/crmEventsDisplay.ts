// Customer Relations item 10 (0.5.121, docs/erp-v6-roadmap.md "The user's
// list of 2026-12-15", item 3 → 10; the user's "go with all recommended
// options", 2026-12-19): exhibitions, conferences, demo days and campaigns,
// and the leads captured at them. Client-safe labels, input checks and the
// pure working-out (tested): an event's results, and when a lead's
// follow-up reminder is due. The data layer is lib/crmEvents.ts.
import { CRM_ORG_TYPES, type CrmOrgType } from "@/lib/crmDisplay";

export const CRM_EVENT_KINDS = ["exhibition", "conference", "demo_day", "campaign"] as const;
export type CrmEventKind = (typeof CRM_EVENT_KINDS)[number];
export const CRM_EVENT_KIND_LABELS: Record<CrmEventKind, string> = {
  exhibition: "Exhibition",
  conference: "Conference",
  demo_day: "Demo day",
  campaign: "Campaign",
};
export function isCrmEventKind(v: unknown): v is CrmEventKind {
  return CRM_EVENT_KINDS.includes(v as CrmEventKind);
}

// New: not followed up yet. Contacted: someone got back to them. Converted:
// now a customer's person (and maybe an opportunity). Discarded: not worth it.
export const CRM_LEAD_STATUSES = ["new", "contacted", "converted", "discarded"] as const;
export type CrmLeadStatus = (typeof CRM_LEAD_STATUSES)[number];
export const CRM_LEAD_STATUS_LABELS: Record<CrmLeadStatus, string> = {
  new: "New",
  contacted: "Contacted",
  converted: "Converted",
  discarded: "Discarded",
};
export const CRM_LEAD_STATUS_BADGE: Record<CrmLeadStatus, string> = {
  new: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
  contacted: "bg-blue-500/15 text-blue-700 dark:text-blue-300",
  converted: "bg-green-500/15 text-green-700 dark:text-green-300",
  discarded: "bg-black/5 dark:bg-white/10 text-black/60 dark:text-white/60",
};

// A lead still New this many days after its event ends is reminded to its
// owner (the user's choice: 7).
export const CRM_LEAD_FOLLOW_UP_DAYS = 7;

const DAY = 86_400_000;
const dayNumber = (iso: string) => Math.round(Date.parse(`${iso}T00:00:00Z`) / DAY);
export const addDays = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);

// The day a lead's follow-up is due: a week after the event ends.
export function leadFollowUpDueOn(eventEndsOn: string): string {
  return addDays(eventEndsOn, CRM_LEAD_FOLLOW_UP_DAYS);
}

// Whether to remind the owner today: still New, its week is up, not yet reminded.
export function leadReminderDue(lead: { status: CrmLeadStatus; reminded: boolean }, eventEndsOn: string, today: string): boolean {
  return lead.status === "new" && !lead.reminded && dayNumber(today) >= dayNumber(leadFollowUpDueOn(eventEndsOn));
}

// Upcoming, on now, or over.
export type CrmEventTiming = "upcoming" | "now" | "past";
export function eventTiming(startsOn: string, endsOn: string, today: string): CrmEventTiming {
  if (today < startsOn) return "upcoming";
  return today > endsOn ? "past" : "now";
}

// ---- Results ----

export type CrmEventResults = {
  leads: number;
  byStatus: Record<CrmLeadStatus, number>;
  // The opportunities the event brought (from converted leads, or linked).
  opportunities: number;
  pipeline: Record<string, number>;
  won: number;
  wonValue: Record<string, number>;
  // The cost divided by the leads, in the event's currency; null without a
  // cost or without leads.
  costPerLead: number | null;
};

const round3 = (n: number) => Math.round(n * 1000) / 1000;

export function crmEventResults(
  event: { cost: number | string | null },
  leads: { status: CrmLeadStatus }[],
  opportunities: { stage: string; value: number | string; currency: string }[]
): CrmEventResults {
  const byStatus: Record<CrmLeadStatus, number> = { new: 0, contacted: 0, converted: 0, discarded: 0 };
  for (const l of leads) byStatus[l.status] += 1;
  const pipeline: Record<string, number> = {};
  const wonValue: Record<string, number> = {};
  let won = 0;
  for (const o of opportunities) {
    const v = Number(o.value) || 0;
    if (o.stage === "won") {
      won += 1;
      wonValue[o.currency] = round3((wonValue[o.currency] ?? 0) + v);
    } else if (o.stage !== "lost") {
      pipeline[o.currency] = round3((pipeline[o.currency] ?? 0) + v);
    }
  }
  const cost = event.cost === null || event.cost === "" ? null : Number(event.cost);
  return {
    leads: leads.length,
    byStatus,
    opportunities: opportunities.length,
    pipeline,
    won,
    wonValue,
    costPerLead: cost !== null && Number.isFinite(cost) && leads.length > 0 ? round3(cost / leads.length) : null,
  };
}

// ---- Inputs ----

export type CrmEventInput = {
  name: string;
  kind: CrmEventKind;
  startsOn: string;
  endsOn: string;
  location: string;
  cost: number | null;
  currency: string;
  goal: string;
  notes: string;
  ownerId: number | null;
  // Our team going (they get the Calendar entry).
  staffIds: number[];
  onCalendar: boolean;
};

export type CrmLeadInput = {
  personName: string;
  organization: string;
  title: string;
  email: string;
  phone: string;
  interest: string;
  notes: string;
  ownerId: number | null;
};

export type CrmLeadConvertInput = {
  // A new prospect (named here), or an existing customer.
  customerId: number | null;
  newCustomer: { name: string; orgType: CrmOrgType; country: string } | null;
  // Add the lead as a person there.
  addPerson: boolean;
  // Also start an opportunity (source Exhibition, linked to the event).
  opportunity: { name: string; value: number; currency: string } | null;
};

function text(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}
const blank = (v: unknown) => v === null || v === undefined || v === "";
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validDate(v: string): boolean {
  if (!ISO.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

function currencyOf(v: unknown): string | null {
  const c = text(v, 10).toUpperCase() || "OMR";
  return /^[A-Z]{3}$/.test(c) ? c : null;
}

function idOf(v: unknown): number | null | "bad" {
  if (blank(v)) return null;
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : "bad";
}

export function parseCrmEventInput(body: unknown): { error: string } | { input: CrmEventInput } {
  const b = (body ?? {}) as Record<string, unknown>;
  const name = text(b.name, 200);
  if (!name) return { error: "Name is required" };
  const kind = blank(b.kind) ? "exhibition" : b.kind;
  if (!isCrmEventKind(kind)) return { error: "Choose the kind" };
  const startsOn = text(b.startsOn, 10);
  if (!validDate(startsOn)) return { error: "Choose the start date" };
  const endsOn = text(b.endsOn, 10) || startsOn;
  if (!validDate(endsOn)) return { error: "Choose the end date" };
  if (endsOn < startsOn) return { error: "It can't end before it starts" };
  const cost = blank(b.cost) ? null : Number(b.cost);
  if (cost !== null && (!Number.isFinite(cost) || cost < 0)) return { error: "The cost can't be negative" };
  const currency = currencyOf(b.currency);
  if (!currency) return { error: "The currency is a 3-letter code, e.g. OMR" };
  const ownerId = idOf(b.ownerId);
  if (ownerId === "bad") return { error: "Choose the owner again" };
  const rawStaff = Array.isArray(b.staffIds) ? b.staffIds : [];
  const staffIds = Array.from(new Set(rawStaff.map(Number)));
  if (staffIds.some((n) => !Number.isInteger(n) || n <= 0)) return { error: "Choose the team again" };
  return {
    input: {
      name,
      kind,
      startsOn,
      endsOn,
      location: text(b.location, 200),
      cost,
      currency,
      goal: text(b.goal, 500),
      notes: text(b.notes, 4000),
      ownerId,
      staffIds,
      onCalendar: b.onCalendar !== false,
    },
  };
}

export function parseCrmLeadInput(body: unknown): { error: string } | { input: CrmLeadInput } {
  const b = (body ?? {}) as Record<string, unknown>;
  const personName = text(b.personName, 200);
  if (!personName) return { error: "The person's name is required" };
  const email = text(b.email, 200);
  if (email && !EMAIL.test(email)) return { error: "That email doesn't look right" };
  const ownerId = idOf(b.ownerId);
  if (ownerId === "bad") return { error: "Choose the owner again" };
  return {
    input: {
      personName,
      organization: text(b.organization, 200),
      title: text(b.title, 200),
      email,
      phone: text(b.phone, 60),
      interest: text(b.interest, 500),
      notes: text(b.notes, 2000),
      ownerId,
    },
  };
}

export function parseCrmLeadConvertInput(body: unknown): { error: string } | { input: CrmLeadConvertInput } {
  const b = (body ?? {}) as Record<string, unknown>;
  let customerId: number | null = null;
  let newCustomer: CrmLeadConvertInput["newCustomer"] = null;
  if (b.target === "existing") {
    const id = idOf(b.customerId);
    if (id === null || id === "bad") return { error: "Choose the customer" };
    customerId = id;
  } else {
    const name = text(b.customerName, 200);
    if (!name) return { error: "Name the new prospect" };
    const orgType = blank(b.orgType) ? "other" : b.orgType;
    if (!CRM_ORG_TYPES.includes(orgType as CrmOrgType)) return { error: "Choose the type" };
    newCustomer = { name, orgType: orgType as CrmOrgType, country: text(b.country, 100) };
  }
  let opportunity: CrmLeadConvertInput["opportunity"] = null;
  if (b.startOpportunity === true) {
    const name = text(b.opportunityName, 200);
    if (!name) return { error: "Name the opportunity" };
    const value = blank(b.opportunityValue) ? 0 : Number(b.opportunityValue);
    if (!Number.isFinite(value) || value < 0) return { error: "The value can't be negative" };
    const currency = currencyOf(b.opportunityCurrency);
    if (!currency) return { error: "The currency is a 3-letter code, e.g. OMR" };
    opportunity = { name, value, currency };
  }
  return { input: { customerId, newCustomer, addPerson: b.addPerson !== false, opportunity } };
}
