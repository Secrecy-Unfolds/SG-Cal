// Customer Relations item 8 (0.5.120, docs/erp-v6-roadmap.md "The user's list
// of 2026-12-15", item 3 → 8; the user's "all recommended options" on
// Telegram, 2026-12-17): the customer's profile, what to offer and when.
// Client-safe labels, input checks and the pure working-out (tested): the
// next budget window, when its reminder is due, and the "what to offer and
// when" list. The data layer is lib/crmProfile.ts.

// ---- The fleet and assets ----

export const CRM_ASSET_TYPES = ["patrol_boat", "interceptor", "rhib", "radar_sensor", "other"] as const;
export type CrmAssetType = (typeof CRM_ASSET_TYPES)[number];
export const CRM_ASSET_TYPE_LABELS: Record<CrmAssetType, string> = {
  patrol_boat: "Patrol boat",
  interceptor: "Interceptor",
  rhib: "RHIB",
  radar_sensor: "Radar / sensor",
  other: "Other",
};
export function isCrmAssetType(v: unknown): v is CrmAssetType {
  return CRM_ASSET_TYPES.includes(v as CrmAssetType);
}

// ---- The mission needs ----

export const CRM_NEED_PRIORITIES = ["high", "medium", "low"] as const;
export type CrmNeedPriority = (typeof CRM_NEED_PRIORITIES)[number];
export const CRM_NEED_PRIORITY_LABELS: Record<CrmNeedPriority, string> = { high: "High", medium: "Medium", low: "Low" };
export const CRM_NEED_PRIORITY_BADGE: Record<CrmNeedPriority, string> = {
  high: "bg-red-500/10 text-red-700 dark:text-red-300",
  medium: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
  low: "bg-black/5 dark:bg-white/10 text-black/60 dark:text-white/60",
};
export function isCrmNeedPriority(v: unknown): v is CrmNeedPriority {
  return CRM_NEED_PRIORITIES.includes(v as CrmNeedPriority);
}

// A need is something to chase while nothing answers it: no opportunity, or
// the one that did was lost.
export function needToChase(need: { opportunity_id: number | null; opportunity_stage: string | null }): boolean {
  return need.opportunity_id === null || need.opportunity_stage === "lost";
}

// ---- Months ----

export const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

export function monthName(month: number | null): string {
  return month !== null && month >= 1 && month <= 12 ? MONTH_NAMES[month - 1] : "";
}

// "2027-06-01" → "June 2027".
export function monthYearLabel(firstOfMonth: string): string {
  return `${monthName(Number(firstOfMonth.slice(5, 7)))} ${firstOfMonth.slice(0, 4)}`;
}

// ---- The budget cycle ----

// The owner hears this many days before the month budget requests are
// prepared (the user's choice: 8 weeks), to get our offer in.
export const CRM_BUDGET_REMINDER_DAYS = 56;
// The dashboard lists the budget windows starting within this many days.
export const CRM_BUDGET_WINDOW_DAYS = 90;
// ... and the assets due for replacement within this many years.
export const CRM_REPLACEMENT_YEARS = 2;

const dayNumber = (iso: string) => Math.round(Date.parse(`${iso}T00:00:00Z`) / 86_400_000);

export type CrmBudgetWindow = {
  // The first day of the preparation month: this year's, while that month
  // hasn't ended, else next year's.
  start: string;
  // It's the preparation month now.
  inProgress: boolean;
  // Days from today to `start` (negative while in progress).
  daysUntil: number;
};

export function nextBudgetWindow(prepMonth: number, today: string): CrmBudgetWindow {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const start = `${prepMonth >= month ? year : year + 1}-${String(prepMonth).padStart(2, "0")}-01`;
  return { start, inProgress: prepMonth === month, daysUntil: dayNumber(start) - dayNumber(today) };
}

// The window to remind the owner about today, or null: from 8 weeks before
// it starts until it starts, once per window (`remindedFor` is the start of
// the last one reminded). Once the month has begun it's too late to remind.
export function budgetReminderDue(prepMonth: number, today: string, remindedFor: string | null): string | null {
  const w = nextBudgetWindow(prepMonth, today);
  if (w.inProgress || w.daysUntil > CRM_BUDGET_REMINDER_DAYS) return null;
  return remindedFor === w.start ? null : w.start;
}

// ---- Inputs ----

export type CrmProfileInput = {
  fiscalYearStartMonth: number | null;
  budgetPrepMonth: number | null;
  budgetApprovalMonth: number | null;
  budgetNotes: string;
  operatingAreas: string[];
};

export type CrmAssetInput = {
  assetType: CrmAssetType;
  model: string;
  quantity: number;
  maker: string;
  isOurs: boolean;
  inServiceYear: number | null;
  replacementYear: number | null;
  notes: string;
};

export type CrmNeedInput = {
  need: string;
  priority: CrmNeedPriority;
  opportunityId: number | null;
  notes: string;
};

function text(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

const blank = (v: unknown) => v === null || v === undefined || v === "";

function monthOf(v: unknown, label: string): { error: string } | { value: number | null } {
  if (blank(v)) return { value: null };
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= 12 ? { value: n } : { error: `Choose the ${label} again` };
}

function yearOf(v: unknown, label: string): { error: string } | { value: number | null } {
  if (blank(v)) return { value: null };
  const n = Number(v);
  return Number.isInteger(n) && n >= 1950 && n <= 2100 ? { value: n } : { error: `${label} must be a year, like 2018` };
}

export const CRM_MAX_AREAS = 30;

// Tags from a list or a comma-separated line: trimmed, no blanks, each once
// (letter case aside, the first spelling kept), at most 30 of 80 characters.
export function parseAreas(v: unknown): string[] {
  const raw = Array.isArray(v) ? v : typeof v === "string" ? v.split(",") : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const tag = text(item, 80);
    if (!tag || seen.has(tag.toLowerCase())) continue;
    seen.add(tag.toLowerCase());
    out.push(tag);
    if (out.length === CRM_MAX_AREAS) break;
  }
  return out;
}

export function parseCrmProfileInput(body: unknown): { error: string } | { input: CrmProfileInput } {
  const b = (body ?? {}) as Record<string, unknown>;
  const fiscal = monthOf(b.fiscalYearStartMonth, "month their fiscal year starts");
  if ("error" in fiscal) return fiscal;
  const prep = monthOf(b.budgetPrepMonth, "month budget requests are prepared");
  if ("error" in prep) return prep;
  const approval = monthOf(b.budgetApprovalMonth, "month the budget is approved");
  if ("error" in approval) return approval;
  return {
    input: {
      fiscalYearStartMonth: fiscal.value,
      budgetPrepMonth: prep.value,
      budgetApprovalMonth: approval.value,
      budgetNotes: text(b.budgetNotes, 2000),
      operatingAreas: parseAreas(b.operatingAreas),
    },
  };
}

export function parseCrmAssetInput(body: unknown): { error: string } | { input: CrmAssetInput } {
  const b = (body ?? {}) as Record<string, unknown>;
  const assetType = blank(b.assetType) ? "other" : b.assetType;
  if (!isCrmAssetType(assetType)) return { error: "Choose the type" };
  const quantity = blank(b.quantity) ? 1 : Number(b.quantity);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10000) return { error: "How many must be a whole number from 1" };
  const inService = yearOf(b.inServiceYear, "In service since");
  if ("error" in inService) return inService;
  const replacement = yearOf(b.replacementYear, "Replacement due");
  if ("error" in replacement) return replacement;
  if (inService.value !== null && replacement.value !== null && replacement.value < inService.value) {
    return { error: "Replacement due can't be before it went into service" };
  }
  return {
    input: {
      assetType,
      model: text(b.model, 200),
      quantity,
      maker: text(b.maker, 200),
      isOurs: b.isOurs === true,
      inServiceYear: inService.value,
      replacementYear: replacement.value,
      notes: text(b.notes, 2000),
    },
  };
}

export function parseCrmNeedInput(body: unknown): { error: string } | { input: CrmNeedInput } {
  const b = (body ?? {}) as Record<string, unknown>;
  const need = text(b.need, 300);
  if (!need) return { error: "Say what they need" };
  const priority = blank(b.priority) ? "medium" : b.priority;
  if (!isCrmNeedPriority(priority)) return { error: "Choose the priority" };
  const opportunityId = blank(b.opportunityId) ? null : Number(b.opportunityId);
  if (opportunityId !== null && (!Number.isInteger(opportunityId) || opportunityId <= 0)) return { error: "Choose the opportunity again" };
  return { input: { need, priority, opportunityId, notes: text(b.notes, 2000) } };
}

// ---- What to offer and when (the Sales Dashboard's list) ----

export type CrmAgendaAccount = {
  customer_id: number;
  customer_name: string;
  owner_name: string | null;
  budget_prep_month: number | null;
  budget_approval_month: number | null;
};

export type CrmAgendaAsset = {
  id: number;
  customer_id: number;
  customer_name: string;
  asset_type: CrmAssetType;
  model: string;
  quantity: number;
  maker: string;
  is_ours: boolean;
  replacement_year: number | null;
};

export type CrmAgendaNeed = {
  id: number;
  customer_id: number;
  customer_name: string;
  need: string;
  priority: CrmNeedPriority;
  opportunity_id: number | null;
  opportunity_name: string | null;
  opportunity_stage: string | null;
};

export type CrmOfferAgenda = {
  budgetWindows: (CrmAgendaAccount & CrmBudgetWindow)[];
  replacements: (CrmAgendaAsset & { overdue: boolean })[];
  needs: CrmAgendaNeed[];
};

// "4 × Patrol boat: FPB 38", "RHIB".
export function assetLabel(a: { asset_type: CrmAssetType; model: string; quantity: number }): string {
  const what = a.model ? `${CRM_ASSET_TYPE_LABELS[a.asset_type]}: ${a.model}` : CRM_ASSET_TYPE_LABELS[a.asset_type];
  return a.quantity > 1 ? `${a.quantity} × ${what}` : what;
}

const PRIORITY_RANK: Record<CrmNeedPriority, number> = { high: 0, medium: 1, low: 2 };

export function crmOfferAgenda(
  data: { accounts: CrmAgendaAccount[]; assets: CrmAgendaAsset[]; needs: CrmAgendaNeed[] },
  today: string
): CrmOfferAgenda {
  const thisYear = Number(today.slice(0, 4));
  const budgetWindows = data.accounts
    .flatMap((a) => {
      if (a.budget_prep_month === null) return [];
      const w = nextBudgetWindow(a.budget_prep_month, today);
      return w.inProgress || w.daysUntil <= CRM_BUDGET_WINDOW_DAYS ? [{ ...a, ...w }] : [];
    })
    .sort((a, b) => a.start.localeCompare(b.start) || a.customer_name.localeCompare(b.customer_name));
  const replacements = data.assets
    .filter((a) => a.replacement_year !== null && a.replacement_year <= thisYear + CRM_REPLACEMENT_YEARS)
    .map((a) => ({ ...a, overdue: (a.replacement_year as number) < thisYear }))
    .sort((a, b) => (a.replacement_year as number) - (b.replacement_year as number) || a.customer_name.localeCompare(b.customer_name));
  const needs = data.needs
    .filter(needToChase)
    .sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || a.customer_name.localeCompare(b.customer_name) || a.need.localeCompare(b.need));
  return { budgetWindows, replacements, needs };
}
