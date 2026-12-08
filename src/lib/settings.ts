import { query } from "@/lib/db";

// Defaults match the previous hardcoded vercel.json cron schedule (midnight
// digest at 00:00 Muscat, Saturday digest at 08:00 Muscat) so behavior is
// unchanged until a Super Admin actually changes something. The daily
// digest's look-ahead window defaults to 24 hours for the same reason. The
// weekly digest's look-ahead window and send-day have **no default** —
// confirmed with the user: until a Super Admin explicitly sets both in
// Settings, the weekly digest simply doesn't fire (see maybeSendWeeklyDigest
// in lib/digests.ts) rather than silently assuming a value.
const DEFAULT_MIDNIGHT_DIGEST_TIME = "00:00";
const DEFAULT_SATURDAY_DIGEST_TIME = "08:00";
const DEFAULT_MIDNIGHT_DIGEST_WINDOW_HOURS = 24;

export type DigestKind = "midnight" | "saturday";

// Internal app_settings keys/DigestKind values keep their original
// "midnight"/"saturday" names even though the UI now calls these "Daily"
// and "Weekly" (the weekly one's day is configurable, so "saturday" is a
// misnomer) — renaming them would orphan any value a Super Admin already
// configured in the real database. Only the user-facing labels and the
// /api/cron/daily-digest + /api/cron/weekly-digest route paths changed.
const TIME_KEY: Record<DigestKind, string> = {
  midnight: "midnight_digest_time",
  saturday: "saturday_digest_time",
};

const LAST_SENT_KEY: Record<DigestKind, string> = {
  midnight: "midnight_digest_last_sent",
  saturday: "saturday_digest_last_sent",
};

const MIDNIGHT_WINDOW_HOURS_KEY = "midnight_digest_window_hours";
const SATURDAY_WINDOW_DAYS_KEY = "saturday_digest_window_days";
const SATURDAY_WEEKDAY_KEY = "saturday_digest_weekday";
const BASE_CURRENCY_KEY = "base_currency";
const DEFAULT_BASE_CURRENCY = "OMR";
// Employee Productivity & Discipline KPIs (Phase 1) — the one piece of
// company-wide config the "auto" dimensions need: a baseline to compare
// check-in/check-out times against. A single org-wide time, not
// per-department/per-employee — simplest default, matches how this app
// doesn't track shift schedules anywhere else either.
const STANDARD_SHIFT_START_KEY = "standard_shift_start_time";
const DEFAULT_STANDARD_SHIFT_START = "08:00";

export function isValidTime(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

// 1 hour to 30 days — generous but sane bounds for "next XX hours".
export function isValidWindowHours(value: number): boolean {
  return Number.isInteger(value) && value >= 1 && value <= 24 * 30;
}

// 1 day to 180 days — generous but sane bounds for "next YY days".
export function isValidWindowDays(value: number): boolean {
  return Number.isInteger(value) && value >= 1 && value <= 180;
}

// 0 (Sunday) through 6 (Saturday) — same convention as time.ts's
// getMuscatNowParts().weekday.
export function isValidWeekday(value: number): boolean {
  return Number.isInteger(value) && value >= 0 && value <= 6;
}

async function getValue(key: string): Promise<string | null> {
  const res = await query<{ value: string }>("SELECT value FROM app_settings WHERE key = $1", [key]);
  return res.rows[0]?.value ?? null;
}

async function setValue(key: string, value: string): Promise<void> {
  await query(
    `INSERT INTO app_settings (key, value, updated_at) VALUES ($1, $2, now())
     ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = now()`,
    [key, value]
  );
}

export async function getDigestSettings(): Promise<{
  midnightDigestTime: string;
  midnightDigestWindowHours: number;
  saturdayDigestTime: string;
  // null until a Super Admin has explicitly set these — there's no silent
  // fallback for either, see the module comment above.
  saturdayDigestWindowDays: number | null;
  saturdayDigestWeekday: number | null;
}> {
  const [midnightTime, saturdayTime, windowHours, windowDays, weekday] = await Promise.all([
    getValue(TIME_KEY.midnight),
    getValue(TIME_KEY.saturday),
    getValue(MIDNIGHT_WINDOW_HOURS_KEY),
    getValue(SATURDAY_WINDOW_DAYS_KEY),
    getValue(SATURDAY_WEEKDAY_KEY),
  ]);
  return {
    midnightDigestTime: midnightTime ?? DEFAULT_MIDNIGHT_DIGEST_TIME,
    midnightDigestWindowHours: windowHours ? parseInt(windowHours, 10) : DEFAULT_MIDNIGHT_DIGEST_WINDOW_HOURS,
    saturdayDigestTime: saturdayTime ?? DEFAULT_SATURDAY_DIGEST_TIME,
    saturdayDigestWindowDays: windowDays ? parseInt(windowDays, 10) : null,
    saturdayDigestWeekday: weekday ? parseInt(weekday, 10) : null,
  };
}

export async function setDigestTime(kind: DigestKind, hhmm: string): Promise<void> {
  await setValue(TIME_KEY[kind], hhmm);
}

export async function setMidnightDigestWindowHours(hours: number): Promise<void> {
  await setValue(MIDNIGHT_WINDOW_HOURS_KEY, String(hours));
}

export async function setSaturdayDigestWindowDays(days: number): Promise<void> {
  await setValue(SATURDAY_WINDOW_DAYS_KEY, String(days));
}

export async function setSaturdayDigestWeekday(weekday: number): Promise<void> {
  await setValue(SATURDAY_WEEKDAY_KEY, String(weekday));
}

// Guards against sending the same digest twice in one day — needed because
// the configured time is checked repeatedly (every reminder-sweep tick, plus
// the old fixed vercel.json cron as a fallback) rather than fired exactly once.
//
// A claim, not a check-then-mark (0.4.65, v5 "Half-done and double-run
// writes" item 11): one atomic upsert sets the last-sent date to today only
// if it isn't today already, and says whether *this* caller did it. Two
// runs at the same moment (the daily cron and a reminder-sweep tick both
// call maybeSendDailyDigest) used to both read "not sent yet" and both
// send. Returns the previous value too, so a send that fails before any
// mail goes out can release the claim (releaseDigestSend) and be retried.
export async function claimDigestSend(
  kind: DigestKind,
  dateKey: string
): Promise<{ claimed: false } | { claimed: true; previous: string | null }> {
  const previous = await getValue(LAST_SENT_KEY[kind]);
  const res = await query(
    `INSERT INTO app_settings (key, value, updated_at) VALUES ($1, $2, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()
     WHERE app_settings.value IS DISTINCT FROM EXCLUDED.value`,
    [LAST_SENT_KEY[kind], dateKey]
  );
  return (res.rowCount ?? 0) > 0 ? { claimed: true, previous } : { claimed: false };
}

export async function releaseDigestSend(kind: DigestKind, dateKey: string, previous: string | null): Promise<void> {
  if (previous === null) {
    await query(`DELETE FROM app_settings WHERE key = $1 AND value = $2`, [LAST_SENT_KEY[kind], dateKey]);
  } else {
    await query(`UPDATE app_settings SET value = $3, updated_at = now() WHERE key = $1 AND value = $2`, [
      LAST_SENT_KEY[kind],
      dateKey,
      previous,
    ]);
  }
}

// v2 currency blending — see docs/erp-v2-roadmap.md's "Currency blending"
// section. Defaults to OMR (the business's home currency) until a Super
// Admin changes it.
export async function getBaseCurrency(): Promise<string> {
  const value = await getValue(BASE_CURRENCY_KEY);
  return value ?? DEFAULT_BASE_CURRENCY;
}

export async function setBaseCurrency(currency: string): Promise<void> {
  await setValue(BASE_CURRENCY_KEY, currency);
}

// SeaGuard's VAT registration number (0.5.75, A6 part 4), printed on tax
// invoices. Empty until a Super Admin sets it in Settings.
const COMPANY_VATIN_KEY = "company_vatin";

export async function getCompanyVatin(): Promise<string> {
  return (await getValue(COMPANY_VATIN_KEY)) ?? "";
}

export async function setCompanyVatin(vatin: string): Promise<void> {
  await setValue(COMPANY_VATIN_KEY, vatin);
}

// A VATIN as typed: letters, digits, spaces and hyphens, at most 30; ""
// clears it. Upper-cased (Oman's are "OM" and digits).
export function normalizeVatin(value: unknown): string | null {
  if (typeof value !== "string") return "";
  const v = value.trim().toUpperCase();
  if (v.length > 30 || !/^[A-Z0-9 -]*$/.test(v)) return null;
  return v;
}

export async function getStandardShiftStartTime(): Promise<string> {
  const value = await getValue(STANDARD_SHIFT_START_KEY);
  return value ?? DEFAULT_STANDARD_SHIFT_START;
}

export async function setStandardShiftStartTime(hhmm: string): Promise<void> {
  await setValue(STANDARD_SHIFT_START_KEY, hhmm);
}
