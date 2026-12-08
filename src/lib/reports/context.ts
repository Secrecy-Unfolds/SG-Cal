import type { SessionPayload } from "@/lib/session";
import { isAdminLevel } from "@/lib/users";
import { loadOrgSnapshot, type OrgSnapshot } from "@/lib/orgHierarchy";
import { getRecordScopeForUser, type RecordScope } from "@/lib/orgScope";
import { formatDateOnly } from "@/lib/procurementDisplay";
import type { ReportCatalogEntry, ReportResult } from "@/lib/reports/types";

// Server-side plumbing shared by every report (lib/reports/registry.ts).

// Bad input from the filter form: the route answers 400 with this message.
export class ReportInputError extends Error {}

export type ReportParams = Record<string, string>;

// Who is asking. Access follows what this person can already open in the
// app (scoped 2026-11-17: "same as viewing"), so every report decides it
// with the same helpers the matching page uses.
export type ReportContext = {
  session: SessionPayload;
  isAdmin: boolean;
  // Loaded once, on first use.
  snapshot(): Promise<OrgSnapshot>;
  // v4 per-record Team/Project narrowing (lib/orgScope.ts): "all" for
  // Admin-level, else the same scope the module pages apply.
  recordScope(): Promise<RecordScope>;
};

export function createReportContext(session: SessionPayload): ReportContext {
  const isAdmin = isAdminLevel(session.role);
  let snapshot: Promise<OrgSnapshot> | null = null;
  const getSnapshot = () => (snapshot ??= loadOrgSnapshot());
  return {
    session,
    isAdmin,
    snapshot: getSnapshot,
    recordScope: async () => (isAdmin ? { kind: "all" } : getRecordScopeForUser(await getSnapshot(), session.uid)),
  };
}

export type ReportDefinition = {
  catalog: ReportCatalogEntry;
  canRun(ctx: ReportContext): Promise<boolean>;
  build(params: ReportParams, ctx: ReportContext): Promise<ReportResult>;
};

// ---- Parameter checks ----

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function dateParam(params: ReportParams, key: string, label: string, required: boolean): string | null {
  const value = params[key]?.trim() ?? "";
  if (value === "") {
    if (required) throw new ReportInputError(`${label} is required`);
    return null;
  }
  const d = new Date(`${value}T00:00:00Z`);
  if (!ISO_DATE.test(value) || isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) {
    throw new ReportInputError(`${label} must be a valid date (YYYY-MM-DD)`);
  }
  return value;
}

// A from/to pair: both optional unless `required`, and never reversed.
export function dateRangeParams(
  params: ReportParams,
  required: boolean,
  labels: { from: string; to: string } = { from: "From", to: "To" }
): { from: string | null; to: string | null } {
  const from = dateParam(params, "from", labels.from, required);
  const to = dateParam(params, "to", labels.to, required);
  if (from && to && from > to) throw new ReportInputError(`${labels.from} must be on or before ${labels.to}`);
  return { from, to };
}

export function idParam(params: ReportParams, key: string, label: string): number | null {
  const value = params[key]?.trim() ?? "";
  if (value === "") return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw new ReportInputError(`${label} is not valid`);
  return n;
}

export function oneOfParam<T extends string>(params: ReportParams, key: string, label: string, allowed: readonly T[]): T | null {
  const value = params[key]?.trim() ?? "";
  if (value === "") return null;
  if (!(allowed as readonly string[]).includes(value)) throw new ReportInputError(`${label} is not valid`);
  return value as T;
}

// "01 Nov 2026 to 17 Nov 2026" (the PDF font has no arrow glyph), "from 01 Nov 2026", "up to 17 Nov 2026", or `whenNone`.
export function describeRange(from: string | null, to: string | null, whenNone: string): string {
  if (from && to) return `${formatDateOnly(from)} to ${formatDateOnly(to)}`;
  if (from) return `from ${formatDateOnly(from)}`;
  if (to) return `up to ${formatDateOnly(to)}`;
  return whenNone;
}

// Totals per currency as "x OMR · y USD", never added across currencies.
export function addTo(totals: Map<string, number>, currency: string, amount: number) {
  if (Number.isFinite(amount)) totals.set(currency, (totals.get(currency) ?? 0) + amount);
}
