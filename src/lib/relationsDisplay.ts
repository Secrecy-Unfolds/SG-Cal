// Client-safe Investor & Government Relations constants and checks (0.5.100,
// docs/erp-v6-roadmap.md "Investor & Government Relations"). No server-only
// imports: the module's pages and forms use these.
//
// An organization here is one row of the shared lists Accounting also uses
// (investors, government_supporters; the user's answer 2026-12-08: "New
// module, shared lists") plus its relationship profile (relation_orgs).
// Accounting sees only the ones handed to it (`in_accounting`; the user:
// "accounting staff should not see the list"), and never the profile.
import { SUPPORTER_TYPE_LABELS, isSupporterType } from "@/lib/governmentSupportDisplay";
import { currencyDecimals, moneyDecimalsError, roundMoney } from "@/lib/moneyPrecision";

export type RelationKind = "investor" | "government";
export const RELATION_KINDS: readonly RelationKind[] = ["investor", "government"];

export const RELATION_KIND_LABELS: Record<RelationKind, string> = {
  investor: "Investor",
  government: "Government body",
};

// The URL segment of each kind's detail page, which is also its tab key in
// lib/moduleTabs.ts (RELATIONS_TABS).
export const RELATION_KIND_SEGMENT: Record<RelationKind, "investors" | "government"> = {
  investor: "investors",
  government: "government",
};

export function isRelationKind(value: unknown): value is RelationKind {
  return value === "investor" || value === "government";
}

export function relationOrgHref(kind: RelationKind, id: number): string {
  return `/relations/${RELATION_KIND_SEGMENT[kind]}/${id}`;
}

// The type as shown: a government body's from its list, an investor's as typed.
export function relationTypeLabel(kind: RelationKind, type: string): string {
  if (kind === "government") return isSupporterType(type) ? SUPPORTER_TYPE_LABELS[type] : type;
  return type;
}

// Where the relationship stands, for both kinds.
export type RelationStatus = "prospect" | "engaged" | "active" | "dormant" | "declined";
export const RELATION_STATUSES: readonly RelationStatus[] = ["prospect", "engaged", "active", "dormant", "declined"];

export const RELATION_STATUS_LABELS: Record<RelationStatus, string> = {
  prospect: "Prospect",
  engaged: "In talks",
  active: "Active",
  dormant: "Dormant",
  declined: "Not pursuing",
};

export const RELATION_STATUS_HINTS: Record<RelationStatus, string> = {
  prospect: "Identified, not yet in touch",
  engaged: "In touch, nothing agreed yet",
  active: "Invested, supporting us, or working with us",
  dormant: "No contact for a while",
  declined: "They said no, or we stopped",
};

export const RELATION_STATUS_BADGE_CLASS: Record<RelationStatus, string> = {
  prospect: "bg-black/5 dark:bg-white/10 text-black/70 dark:text-white/70",
  engaged: "bg-blue-500/15 text-blue-700 dark:text-blue-300",
  active: "bg-green-500/15 text-green-700 dark:text-green-300",
  dormant: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  declined: "bg-red-500/15 text-red-700 dark:text-red-300",
};

export function isRelationStatus(value: unknown): value is RelationStatus {
  return RELATION_STATUSES.includes(value as RelationStatus);
}

export type RelationPriority = "high" | "medium" | "low";
export const RELATION_PRIORITIES: readonly RelationPriority[] = ["high", "medium", "low"];

export const RELATION_PRIORITY_LABELS: Record<RelationPriority, string> = {
  high: "High",
  medium: "Medium",
  low: "Low",
};

export const RELATION_PRIORITY_CLASS: Record<RelationPriority, string> = {
  high: "text-red-700 dark:text-red-300",
  medium: "text-black/70 dark:text-white/70",
  low: "text-black/40 dark:text-white/40",
};

export function isRelationPriority(value: unknown): value is RelationPriority {
  return RELATION_PRIORITIES.includes(value as RelationPriority);
}

// An investor's type is free text in the shared list (Accounting's form has
// always taken any text); these are the suggestions the form offers.
export const INVESTOR_TYPE_SUGGESTIONS: readonly string[] = [
  "Angel / individual",
  "Venture capital",
  "Family office",
  "Corporate",
  "Government or sovereign fund",
  "Bank or lender",
  "Accelerator or incubator",
  "Other",
];

// ---- What a form sends (pure, for the routes and tests) ----

export type RelationOrgInput = {
  name: string;
  // investors.entity_type, or government_supporters.supporter_type
  type: string;
  // the shared list's own contact line, which Accounting also shows
  contact: string;
  status: RelationStatus;
  priority: RelationPriority;
  ownerId: number | null;
  website: string;
  email: string;
  phone: string;
  location: string;
  source: string;
  ndaSignedOn: string | null;
  notes: string;
};

export const RELATION_TEXT_LIMITS = {
  name: 200,
  type: 100,
  contact: 300,
  website: 300,
  email: 200,
  phone: 60,
  location: 200,
  source: 300,
  notes: 5000,
} as const;

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

// The organization a request body describes, or the reason it can't be
// saved. `isGovType` checks a government body's type (lib/governmentSupportDisplay.ts).
export function parseRelationOrgInput(
  kind: RelationKind,
  body: unknown,
  isGovType: (v: unknown) => boolean
): { ok: true; value: RelationOrgInput } | { ok: false; error: string } {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const name = text(b.name);
  if (!name) return { ok: false, error: "Name is required" };

  let type = text(b.type);
  if (kind === "government") {
    if (!type) type = "other";
    if (!isGovType(type)) return { ok: false, error: "Pick the kind of government body" };
  }

  const status = b.status === undefined || b.status === "" ? "prospect" : b.status;
  if (!isRelationStatus(status)) return { ok: false, error: "Pick a status" };
  const priority = b.priority === undefined || b.priority === "" ? "medium" : b.priority;
  if (!isRelationPriority(priority)) return { ok: false, error: "Pick a priority" };

  let ownerId: number | null = null;
  if (b.ownerId !== undefined && b.ownerId !== null && b.ownerId !== "") {
    const n = Number(b.ownerId);
    if (!Number.isInteger(n) || n <= 0) return { ok: false, error: "Pick the owner from the list" };
    ownerId = n;
  }

  const nda = text(b.ndaSignedOn);
  if (nda && !isIsoDate(nda)) return { ok: false, error: "The NDA date isn't a valid date" };

  const value: RelationOrgInput = {
    name,
    type,
    contact: text(b.contact),
    status,
    priority,
    ownerId,
    website: text(b.website),
    email: text(b.email),
    phone: text(b.phone),
    location: text(b.location),
    source: text(b.source),
    ndaSignedOn: nda || null,
    notes: text(b.notes),
  };

  for (const [field, max] of Object.entries(RELATION_TEXT_LIMITS) as [keyof typeof RELATION_TEXT_LIMITS, number][]) {
    if (value[field].length > max) return { ok: false, error: `Keep ${FIELD_NAMES[field]} under ${max} characters` };
  }
  if (value.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.email)) return { ok: false, error: "The email address doesn't look right" };
  return { ok: true, value };
}

const FIELD_NAMES: Record<keyof typeof RELATION_TEXT_LIMITS, string> = {
  name: "the name",
  type: "the type",
  contact: "the contact line",
  website: "the website",
  email: "the email",
  phone: "the phone",
  location: "the location",
  source: "how we met",
  notes: "the notes",
};

export type RelationContactInput = {
  name: string;
  title: string;
  email: string;
  phone: string;
  notes: string;
  isPrimary: boolean;
};

export function parseRelationContactInput(body: unknown): { ok: true; value: RelationContactInput } | { ok: false; error: string } {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const value: RelationContactInput = {
    name: text(b.name),
    title: text(b.title),
    email: text(b.email),
    phone: text(b.phone),
    notes: text(b.notes),
    isPrimary: b.isPrimary === true,
  };
  if (!value.name) return { ok: false, error: "Name is required" };
  if (value.name.length > 200 || value.title.length > 200) return { ok: false, error: "Keep the name and title under 200 characters" };
  if (value.email.length > 200 || value.phone.length > 60) return { ok: false, error: "Keep the email under 200 and the phone under 60 characters" };
  if (value.notes.length > 2000) return { ok: false, error: "Keep the notes under 2,000 characters" };
  if (value.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.email)) return { ok: false, error: "The email address doesn't look right" };
  return { ok: true, value };
}

// A website as typed ("seaguard.om") as a link the browser can open, or null
// when it isn't one (only http/https links are made clickable).
export function websiteHref(website: string): string | null {
  const w = website.trim();
  if (!w) return null;
  const withScheme = /^https?:\/\//i.test(w) ? w : `https://${w}`;
  try {
    const u = new URL(withScheme);
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

// ---- Meetings and follow-ups (0.5.101, part 2) ----

export type InteractionKind = "meeting" | "call" | "email" | "visit" | "documents" | "other";
export const INTERACTION_KINDS: readonly InteractionKind[] = ["meeting", "call", "email", "visit", "documents", "other"];

export const INTERACTION_KIND_LABELS: Record<InteractionKind, string> = {
  meeting: "Meeting",
  call: "Call",
  email: "Email",
  visit: "Visit",
  documents: "Documents sent",
  other: "Note",
};

// The kinds that happen at a time with people present, so can go on the
// Calendar (as a meeting for our attendees) and have a length.
export const CALENDAR_KINDS: readonly InteractionKind[] = ["meeting", "call", "visit"];

export function isInteractionKind(value: unknown): value is InteractionKind {
  return INTERACTION_KINDS.includes(value as InteractionKind);
}

export type InteractionInput = {
  kind: InteractionKind;
  // "YYYY-MM-DD" and "HH:MM", Muscat time
  date: string;
  time: string;
  durationMinutes: number | null;
  subject: string;
  notes: string;
  nextStep: string;
  followUpOn: string | null;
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

export function parseInteractionInput(body: unknown): { ok: true; value: InteractionInput } | { ok: false; error: string } {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  if (!isInteractionKind(b.kind)) return { ok: false, error: "Pick what kind of contact it was" };
  const kind = b.kind;
  const date = text(b.date);
  if (!isIsoDate(date)) return { ok: false, error: "Pick the date" };
  const time = text(b.time);
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return { ok: false, error: "Pick the time" };
  const subject = text(b.subject);
  if (!subject) return { ok: false, error: "Say what it was about" };
  if (subject.length > 200) return { ok: false, error: "Keep what it was about under 200 characters" };
  const notes = text(b.notes);
  if (notes.length > 10000) return { ok: false, error: "Keep the notes under 10,000 characters" };
  const nextStep = text(b.nextStep);
  if (nextStep.length > 500) return { ok: false, error: "Keep the next step under 500 characters" };
  const followUpOn = text(b.followUpOn);
  if (followUpOn && !isIsoDate(followUpOn)) return { ok: false, error: "The follow-up date isn't a valid date" };

  let durationMinutes: number | null = null;
  if (CALENDAR_KINDS.includes(kind)) {
    const d = b.durationMinutes === undefined || b.durationMinutes === null || b.durationMinutes === "" ? 60 : Number(b.durationMinutes);
    if (!Number.isInteger(d) || d < 5 || d > 1440) return { ok: false, error: "The length is 5 minutes to 24 hours" };
    durationMinutes = d;
  }

  const userIds = idList(b.userIds);
  const contactIds = idList(b.contactIds);
  if (!userIds || !contactIds) return { ok: false, error: "Pick the people from the lists" };
  const onCalendar = b.onCalendar === true && CALENDAR_KINDS.includes(kind);
  if (onCalendar && userIds.length === 0) return { ok: false, error: "Pick who from our side attends, to put it on the Calendar" };

  return {
    ok: true,
    value: { kind, date, time, durationMinutes, subject, notes, nextStep, followUpOn: followUpOn || null, userIds, contactIds, onCalendar },
  };
}

// Where a follow-up stands against Muscat's today ("YYYY-MM-DD").
export type FollowUpState = "done" | "overdue" | "today" | "soon" | "later";

export function followUpState(followUpOn: string, done: boolean, today: string): FollowUpState {
  if (done) return "done";
  if (followUpOn < today) return "overdue";
  if (followUpOn === today) return "today";
  const days = (Date.parse(`${followUpOn}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000;
  return days <= 7 ? "soon" : "later";
}

export const FOLLOW_UP_STATE_LABELS: Record<FollowUpState, string> = {
  done: "Done",
  overdue: "Overdue",
  today: "Due today",
  soon: "Next 7 days",
  later: "Later",
};

export const FOLLOW_UP_STATE_CLASS: Record<FollowUpState, string> = {
  done: "bg-green-500/15 text-green-700 dark:text-green-300",
  overdue: "bg-red-500/15 text-red-700 dark:text-red-300",
  today: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  soon: "bg-blue-500/15 text-blue-700 dark:text-blue-300",
  later: "bg-black/5 dark:bg-white/10 text-black/70 dark:text-white/70",
};

// The Calendar meeting's title: what kind, with whom. The notes stay here.
export function calendarTitle(kind: InteractionKind, orgName: string): string {
  return `${INTERACTION_KIND_LABELS[kind]} with ${orgName}`;
}

// ---- Funding rounds (0.5.102, part 3) ----

export type RoundType = "equity" | "loan";
export const ROUND_TYPES: readonly RoundType[] = ["equity", "loan"];
export const ROUND_TYPE_LABELS: Record<RoundType, string> = { equity: "Equity", loan: "Loan" };

export type RoundStatus = "planned" | "open" | "closed" | "cancelled";
export const ROUND_STATUSES: readonly RoundStatus[] = ["planned", "open", "closed", "cancelled"];
export const ROUND_STATUS_LABELS: Record<RoundStatus, string> = {
  planned: "Planned",
  open: "Open",
  closed: "Closed",
  cancelled: "Cancelled",
};
export const ROUND_STATUS_BADGE_CLASS: Record<RoundStatus, string> = {
  planned: "bg-black/5 dark:bg-white/10 text-black/70 dark:text-white/70",
  open: "bg-blue-500/15 text-blue-700 dark:text-blue-300",
  closed: "bg-green-500/15 text-green-700 dark:text-green-300",
  cancelled: "bg-red-500/15 text-red-700 dark:text-red-300",
};

export type RoundStage =
  | "identified"
  | "contacted"
  | "meeting"
  | "materials"
  | "due_diligence"
  | "term_sheet"
  | "committed"
  | "invested"
  | "declined";

export const ROUND_STAGES: readonly RoundStage[] = [
  "identified",
  "contacted",
  "meeting",
  "materials",
  "due_diligence",
  "term_sheet",
  "committed",
  "invested",
  "declined",
];

export const ROUND_STAGE_LABELS: Record<RoundStage, string> = {
  identified: "Identified",
  contacted: "Contacted",
  meeting: "Meeting held",
  materials: "Materials sent",
  due_diligence: "Due diligence",
  term_sheet: "Term sheet",
  committed: "Committed",
  invested: "Invested",
  declined: "Declined",
};

export const ROUND_STAGE_BADGE_CLASS: Record<RoundStage, string> = {
  identified: "bg-black/5 dark:bg-white/10 text-black/70 dark:text-white/70",
  contacted: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  meeting: "bg-blue-500/15 text-blue-700 dark:text-blue-300",
  materials: "bg-indigo-500/15 text-indigo-700 dark:text-indigo-300",
  due_diligence: "bg-violet-500/15 text-violet-700 dark:text-violet-300",
  term_sheet: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  committed: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  invested: "bg-green-500/20 text-green-800 dark:text-green-200",
  declined: "bg-red-500/15 text-red-700 dark:text-red-300",
};

export function isRoundStage(value: unknown): value is RoundStage {
  return ROUND_STAGES.includes(value as RoundStage);
}

// Still being worked on: not yet committed, invested or declined.
export const PIPELINE_STAGES: readonly RoundStage[] = ["identified", "contacted", "meeting", "materials", "due_diligence", "term_sheet"];

// Invested is reached only by linking the investment Accounting recorded
// (the user's answer, 2026-12-08: the accountant records the money).
export const MANUAL_STAGES: readonly RoundStage[] = ROUND_STAGES.filter((s) => s !== "invested");

function amount(value: unknown): number | null | "bad" {
  if (value === undefined || value === null || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) && n > 0 ? n : "bad";
}

export type RoundInput = {
  name: string;
  roundType: RoundType;
  targetAmount: number;
  currency: string;
  preMoneyValuation: number | null;
  equityOfferedPct: number | null;
  opensOn: string | null;
  closesOn: string | null;
  status: RoundStatus;
  notes: string;
};

export function parseRoundInput(body: unknown): { ok: true; value: RoundInput } | { ok: false; error: string } {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const name = text(b.name);
  if (!name) return { ok: false, error: "Name the round (e.g. Seed)" };
  if (name.length > 120) return { ok: false, error: "Keep the name under 120 characters" };
  if (b.roundType !== "equity" && b.roundType !== "loan") return { ok: false, error: "Pick equity or loan" };
  const roundType = b.roundType;
  const currency = text(b.currency).toUpperCase() || "OMR";
  if (!/^[A-Z]{3}$/.test(currency)) return { ok: false, error: "Pick the currency" };
  const target = amount(b.targetAmount);
  if (target === null || target === "bad") return { ok: false, error: "The target must be more than zero" };
  let pre = amount(b.preMoneyValuation);
  if (pre === "bad") return { ok: false, error: "The pre-money valuation must be more than zero" };
  let pct: number | null = null;
  if (b.equityOfferedPct !== undefined && b.equityOfferedPct !== null && b.equityOfferedPct !== "") {
    const n = Number(b.equityOfferedPct);
    if (!Number.isFinite(n) || n <= 0 || n > 100) return { ok: false, error: "The % offered is more than 0 and at most 100" };
    pct = Math.round(n * 1000) / 1000;
  }
  // A loan has no valuation or equity.
  if (roundType === "loan") {
    pre = null;
    pct = null;
  }
  const decimals = moneyDecimalsError(currency, { Target: target, "Pre-money valuation": pre });
  if (decimals) return { ok: false, error: decimals };
  const opensOn = text(b.opensOn);
  const closesOn = text(b.closesOn);
  if (opensOn && !isIsoDate(opensOn)) return { ok: false, error: "The opening date isn't a valid date" };
  if (closesOn && !isIsoDate(closesOn)) return { ok: false, error: "The target close date isn't a valid date" };
  if (opensOn && closesOn && closesOn < opensOn) return { ok: false, error: "The target close is before the opening date" };
  const status = b.status === undefined || b.status === "" ? "planned" : b.status;
  if (!ROUND_STATUSES.includes(status as RoundStatus)) return { ok: false, error: "Pick the round's status" };
  const notes = text(b.notes);
  if (notes.length > 5000) return { ok: false, error: "Keep the notes under 5,000 characters" };
  return {
    ok: true,
    value: {
      name,
      roundType,
      targetAmount: target,
      currency,
      preMoneyValuation: pre,
      equityOfferedPct: pct,
      opensOn: opensOn || null,
      closesOn: closesOn || null,
      status: status as RoundStatus,
      notes,
    },
  };
}

export type RoundEntryInput = {
  expectedAmount: number | null;
  committedAmount: number | null;
  committedOn: string | null;
  declinedReason: string;
  notes: string;
};

// An investor's amounts and notes in a round (its stage changes separately).
export function parseRoundEntryInput(body: unknown, currency: string): { ok: true; value: RoundEntryInput } | { ok: false; error: string } {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const expected = amount(b.expectedAmount);
  if (expected === "bad") return { ok: false, error: "The expected amount must be more than zero" };
  const committed = amount(b.committedAmount);
  if (committed === "bad") return { ok: false, error: "The committed amount must be more than zero" };
  const decimals = moneyDecimalsError(currency, { "Expected amount": expected, "Committed amount": committed });
  if (decimals) return { ok: false, error: decimals };
  const committedOn = text(b.committedOn);
  if (committedOn && !isIsoDate(committedOn)) return { ok: false, error: "The commitment date isn't a valid date" };
  const declinedReason = text(b.declinedReason);
  const notes = text(b.notes);
  if (declinedReason.length > 500 || notes.length > 5000) return { ok: false, error: "Keep the reason under 500 and the notes under 5,000 characters" };
  return { ok: true, value: { expectedAmount: expected, committedAmount: committed, committedOn: committedOn || null, declinedReason, notes } };
}

// What a round adds up to. Committed counts committed and invested entries;
// the pipeline is what's still being worked on (their expected amounts).
export type RoundTotals = {
  committed: number;
  pipeline: number;
  investors: number;
  byStage: Partial<Record<RoundStage, number>>;
  postMoney: number | null;
  // the stake the target buys at the pre-money valuation, in %
  impliedPct: number | null;
};

export function roundTotals(
  round: { target_amount: string | number; pre_money_valuation: string | number | null },
  entries: { stage: RoundStage; expected_amount: string | number | null; committed_amount: string | number | null }[]
): RoundTotals {
  const num = (v: string | number | null) => (v === null ? 0 : Number(v));
  let committed = 0;
  let pipeline = 0;
  const byStage: Partial<Record<RoundStage, number>> = {};
  for (const e of entries) {
    byStage[e.stage] = (byStage[e.stage] ?? 0) + 1;
    if (e.stage === "committed" || e.stage === "invested") committed += num(e.committed_amount);
    else if (PIPELINE_STAGES.includes(e.stage)) pipeline += num(e.expected_amount);
  }
  const target = num(round.target_amount);
  const pre = round.pre_money_valuation === null ? null : num(round.pre_money_valuation);
  const postMoney = pre === null ? null : pre + target;
  return {
    committed: Math.round(committed * 1000) / 1000,
    pipeline: Math.round(pipeline * 1000) / 1000,
    investors: entries.length,
    byStage,
    postMoney,
    impliedPct: postMoney ? Math.round((target / postMoney) * 100000) / 1000 : null,
  };
}

// An investor's stake for an amount at a round's post-money valuation, in %.
export function stakePct(amountValue: string | number | null, postMoney: number | null): number | null {
  if (amountValue === null || !postMoney) return null;
  return Math.round((Number(amountValue) / postMoney) * 100000) / 1000;
}

// A round's amounts are large: written with thousands separators and the
// currency's decimals ("500,000.000"), unlike the app's ledger tables.
export function groupedAmount(value: number | string, currency: string): string {
  const n = typeof value === "string" ? parseFloat(value) : value;
  if (!Number.isFinite(n)) return "—";
  const d = currencyDecimals(currency);
  return roundMoney(n, currency).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
}

// ---- Government requests and obligations (0.5.103, part 4) ----

export type RequestKind = "grant" | "in_kind" | "endorsement" | "mou" | "approval" | "pilot" | "other";
export const REQUEST_KINDS: readonly RequestKind[] = ["grant", "in_kind", "endorsement", "mou", "approval", "pilot", "other"];
export const REQUEST_KIND_LABELS: Record<RequestKind, string> = {
  grant: "Grant or funding",
  in_kind: "In-kind support",
  endorsement: "Endorsement or letter",
  mou: "MOU or partnership",
  approval: "Approval or licence",
  pilot: "Pilot project",
  other: "Other",
};

export type RequestStage = "preparing" | "submitted" | "under_review" | "approved" | "rejected" | "received";
export const REQUEST_STAGES: readonly RequestStage[] = ["preparing", "submitted", "under_review", "approved", "rejected", "received"];
export const REQUEST_STAGE_LABELS: Record<RequestStage, string> = {
  preparing: "Preparing",
  submitted: "Submitted",
  under_review: "Under review",
  approved: "Approved",
  rejected: "Rejected",
  received: "Received",
};
export const REQUEST_STAGE_BADGE_CLASS: Record<RequestStage, string> = {
  preparing: "bg-black/5 dark:bg-white/10 text-black/70 dark:text-white/70",
  submitted: "bg-blue-500/15 text-blue-700 dark:text-blue-300",
  under_review: "bg-violet-500/15 text-violet-700 dark:text-violet-300",
  approved: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  rejected: "bg-red-500/15 text-red-700 dark:text-red-300",
  received: "bg-green-500/20 text-green-800 dark:text-green-200",
};

export function isRequestStage(value: unknown): value is RequestStage {
  return REQUEST_STAGES.includes(value as RequestStage);
}

// Received is reached only by linking the support record Accounting made.
export const MANUAL_REQUEST_STAGES: readonly RequestStage[] = REQUEST_STAGES.filter((s) => s !== "received");

// Still waiting on them or on us: not yet decided.
export const OPEN_REQUEST_STAGES: readonly RequestStage[] = ["preparing", "submitted", "under_review"];

export type RequestInput = {
  kind: RequestKind;
  title: string;
  reference: string;
  currency: string;
  amountRequested: number | null;
  notes: string;
  ownerId: number | null;
};

export function parseRequestInput(body: unknown): { ok: true; value: RequestInput } | { ok: false; error: string } {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  if (!REQUEST_KINDS.includes(b.kind as RequestKind)) return { ok: false, error: "Pick what kind of request it is" };
  const title = text(b.title);
  if (!title) return { ok: false, error: "Say what's being requested" };
  if (title.length > 200) return { ok: false, error: "Keep the title under 200 characters" };
  const reference = text(b.reference);
  if (reference.length > 100) return { ok: false, error: "Keep the reference under 100 characters" };
  const currency = text(b.currency).toUpperCase() || "OMR";
  if (!/^[A-Z]{3}$/.test(currency)) return { ok: false, error: "Pick the currency" };
  const requested = amount(b.amountRequested);
  if (requested === "bad") return { ok: false, error: "The amount requested must be more than zero" };
  const decimals = moneyDecimalsError(currency, { "Amount requested": requested });
  if (decimals) return { ok: false, error: decimals };
  const notes = text(b.notes);
  if (notes.length > 5000) return { ok: false, error: "Keep the notes under 5,000 characters" };
  let ownerId: number | null = null;
  if (b.ownerId !== undefined && b.ownerId !== null && b.ownerId !== "") {
    const n = Number(b.ownerId);
    if (!Number.isInteger(n) || n <= 0) return { ok: false, error: "Pick the owner from the list" };
    ownerId = n;
  }
  return { ok: true, value: { kind: b.kind as RequestKind, title, reference, currency, amountRequested: requested, notes, ownerId } };
}

export type RequestStageChange = {
  stage: RequestStage;
  submittedOn: string | null;
  decidedOn: string | null;
  amountApproved: number | null;
  decisionNotes: string;
};

export function parseRequestStageChange(body: unknown, currency: string): { ok: true; value: RequestStageChange } | { ok: false; error: string } {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  if (!isRequestStage(b.stage)) return { ok: false, error: "Pick the stage" };
  const submittedOn = text(b.submittedOn);
  const decidedOn = text(b.decidedOn);
  if ((submittedOn && !isIsoDate(submittedOn)) || (decidedOn && !isIsoDate(decidedOn))) return { ok: false, error: "That date isn't a valid date" };
  const approved = amount(b.amountApproved);
  if (approved === "bad") return { ok: false, error: "The amount approved must be more than zero" };
  const decimals = moneyDecimalsError(currency, { "Amount approved": approved });
  if (decimals) return { ok: false, error: decimals };
  const decisionNotes = text(b.decisionNotes);
  if (decisionNotes.length > 2000) return { ok: false, error: "Keep the decision notes under 2,000 characters" };
  return { ok: true, value: { stage: b.stage, submittedOn: submittedOn || null, decidedOn: decidedOn || null, amountApproved: approved, decisionNotes } };
}

export type ObligationKind = "report" | "milestone" | "condition";
export const OBLIGATION_KINDS: readonly ObligationKind[] = ["report", "milestone", "condition"];
export const OBLIGATION_KIND_LABELS: Record<ObligationKind, string> = {
  report: "Report owed",
  milestone: "Milestone",
  condition: "Condition",
};

export type ObligationInput = {
  kind: ObligationKind;
  title: string;
  details: string;
  dueOn: string | null;
  ownerId: number | null;
  requestId: number | null;
  roundInvestorId: number | null;
};

export function parseObligationInput(body: unknown): { ok: true; value: ObligationInput } | { ok: false; error: string } {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  if (!OBLIGATION_KINDS.includes(b.kind as ObligationKind)) return { ok: false, error: "Pick what kind it is" };
  const title = text(b.title);
  if (!title) return { ok: false, error: "Say what's owed" };
  if (title.length > 200) return { ok: false, error: "Keep the title under 200 characters" };
  const details = text(b.details);
  if (details.length > 5000) return { ok: false, error: "Keep the details under 5,000 characters" };
  const dueOn = text(b.dueOn);
  if (dueOn && !isIsoDate(dueOn)) return { ok: false, error: "The due date isn't a valid date" };
  const id = (v: unknown): number | null | "bad" => {
    if (v === undefined || v === null || v === "") return null;
    const n = Number(v);
    return Number.isInteger(n) && n > 0 ? n : "bad";
  };
  const ownerId = id(b.ownerId);
  const requestId = id(b.requestId);
  const roundInvestorId = id(b.roundInvestorId);
  if (ownerId === "bad" || requestId === "bad" || roundInvestorId === "bad") return { ok: false, error: "Pick from the lists" };
  if (requestId !== null && roundInvestorId !== null) return { ok: false, error: "Tie it to a request or a funding round, not both" };
  return { ok: true, value: { kind: b.kind as ObligationKind, title, details, dueOn: dueOn || null, ownerId, requestId, roundInvestorId } };
}

// An obligation is reminded a week ahead and on the day.
export const OBLIGATION_EARLY_DAYS = 7;
