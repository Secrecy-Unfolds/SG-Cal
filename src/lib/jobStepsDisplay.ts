// Scheduled jobs and their steps (0.5.99, gap audit; the user: "1"). Before,
// a failing step only reached the server logs, one failure in the reminder
// sweep stopped every step after it, and nothing noticed if a job stopped
// running. Pure, for tests and the Settings card; lib/jobSteps.ts records
// and alerts.

export const JOBS = {
  sweep: {
    label: "Reminder sweep",
    schedule: "every 10–15 minutes, from the external scheduler",
    staleAfterMinutes: 120,
    stops: "meeting and task reminders, document expiry notices, the digests, recurring expenses and income",
  },
  nightly: {
    label: "Nightly job",
    schedule: "daily at midnight Muscat time (Vercel)",
    staleAfterMinutes: 26 * 60,
    stops: "monthly depreciation and the clean-up of old logs",
  },
  morning: {
    label: "Morning job",
    schedule: "daily at 8 am Muscat time (Vercel)",
    staleAfterMinutes: 26 * 60,
    stops: "the weekly digest's fallback",
  },
  blobs: {
    label: "File clean-up",
    schedule: "daily at 7 am Muscat time (Vercel)",
    staleAfterMinutes: 26 * 60,
    stops: "the clean-up of unused uploaded files",
  },
} as const;

export type JobKey = keyof typeof JOBS;
export const JOB_KEYS = Object.keys(JOBS) as JobKey[];

export const JOB_STEPS = [
  { key: "sweep.reminders", job: "sweep", label: "Meeting and task reminders" },
  { key: "sweep.documents", job: "sweep", label: "Document expiry reminders" },
  // 0.5.101: Investor & Government Relations follow-ups due; 0.5.103: and
  // obligations (reports, milestones, conditions).
  { key: "sweep.relations", job: "sweep", label: "Relations reminders (follow-ups, obligations)" },
  { key: "sweep.digests", job: "sweep", label: "Daily and weekly digests" },
  { key: "sweep.recurring_expenses", job: "sweep", label: "Recurring expenses" },
  { key: "sweep.recurring_income", job: "sweep", label: "Recurring income" },
  { key: "sweep.gl", job: "sweep", label: "Ledger posting" },
  // 0.5.111: days left without a check-out close at the last time the ERP
  // was open (lib/hr.ts autoCheckOutOpenDays).
  { key: "sweep.attendance", job: "sweep", label: "Automatic check-out" },
  // 0.5.115: Customer Relations follow-ups due (lib/crmActivities.ts);
  // 0.5.116: and tender submission deadlines (lib/crmTenders.ts);
  // 0.5.120: budget windows (lib/crmProfile.ts); 0.5.121: event leads still
  // New a week on (lib/crmEvents.ts). Label brought up to date in 0.5.123.
  // 0.5.124: partner agreements ending within 60 days (lib/crmPartners.ts).
  { key: "sweep.crm", job: "sweep", label: "Customer follow-ups, tender deadlines, budget windows, event leads and partner renewals" },
  { key: "nightly.digest", job: "nightly", label: "Daily digest (fallback)" },
  { key: "nightly.data_access_cleanup", job: "nightly", label: "Data access log clean-up" },
  { key: "nightly.login_cleanup", job: "nightly", label: "Sign-in attempts clean-up" },
  { key: "nightly.gl", job: "nightly", label: "Ledger posting" },
  { key: "nightly.depreciation", job: "nightly", label: "Depreciation" },
  { key: "morning.weekly_digest", job: "morning", label: "Weekly digest (fallback)" },
  { key: "blobs.sweep", job: "blobs", label: "Unused file clean-up" },
] as const satisfies readonly { key: string; job: JobKey; label: string }[];

export type JobStepKey = (typeof JOB_STEPS)[number]["key"];

// The row a job's own run is recorded on ("sweep.run"), which the other
// jobs watch.
export const runKey = (job: JobKey) => `${job}.run`;

export function stepInfo(key: string): { job: JobKey; label: string } | null {
  return JOB_STEPS.find((s) => s.key === key) ?? null;
}

// Whether a job that last ran at `lastRunAt` should have run again by `now`.
// Never having run counts only where the caller says so (a Vercel job hasn't
// had its first night yet right after a deploy).
export function isStale(lastRunAt: Date | null, now: Date, staleAfterMinutes: number, neverCounts = false): boolean {
  if (!lastRunAt) return neverCounts;
  return now.getTime() - lastRunAt.getTime() > staleAfterMinutes * 60_000;
}

export type StepRecord = { last_ok_at: Date | null; last_error: string | null; last_error_at: Date | null };

// A step failing is one whose latest outcome is an error.
export function stepState(r: StepRecord | null): "never" | "ok" | "failing" {
  if (!r || (!r.last_ok_at && !r.last_error_at)) return "never";
  if (r.last_error_at && (!r.last_ok_at || r.last_error_at.getTime() >= r.last_ok_at.getTime())) return "failing";
  return "ok";
}

// An error's text for the record and the email: its message, shortened.
export function errorText(err: unknown, max = 500): string {
  const text = err instanceof Error ? err.message || err.name : typeof err === "string" ? err : JSON.stringify(err) ?? String(err);
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
