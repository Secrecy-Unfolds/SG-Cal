import { escapeHtml, introText, wrap } from "@/lib/emailShell";
import { formatMuscatDateTime } from "@/lib/time";

// Scheduled job alerts to the Super Admin (0.5.99, lib/jobSteps.ts): a step
// that failed, or a job that stopped running. At most one a day for each.

export function jobStepFailedEmail(opts: { jobLabel: string; stepLabel: string; error: string; at: Date }): { subject: string; html: string } {
  const when = formatMuscatDateTime(opts.at);
  return {
    subject: `Scheduled job failed: ${opts.stepLabel}`,
    html: wrap(
      `${opts.jobLabel}: ${opts.stepLabel} failed`,
      "Scheduled job failed",
      introText(
        `${opts.jobLabel}: "${opts.stepLabel}" failed at ${when}. The job's other steps carried on, and this one is tried again on the next run. This email comes at most once a day for it; Settings → Scheduled jobs shows how it's doing.`
      ) +
        `<div style="margin:0 0 14px; padding:12px 14px; background:#f9fafb; border-left:3px solid #dc2626; font-size:13px; color:#111827; font-family:ui-monospace,Consolas,monospace; white-space:pre-wrap;">${escapeHtml(
          opts.error
        )}</div>`
    ),
  };
}

export function jobStoppedEmail(opts: { jobLabel: string; schedule: string; stops: string; lastRunAt: Date | null }): { subject: string; html: string } {
  const since = opts.lastRunAt ? `hasn't run since ${formatMuscatDateTime(opts.lastRunAt)}` : "has never run";
  return {
    subject: `Scheduled job not running: ${opts.jobLabel}`,
    html: wrap(
      `${opts.jobLabel} ${since}`,
      "Scheduled job not running",
      introText(
        `The ${opts.jobLabel.toLowerCase()} (${opts.schedule}) ${since}. Until it runs again, these stop: ${opts.stops}. Check its scheduler. This email comes at most once a day; Settings → Scheduled jobs shows each job's last run.`
      )
    ),
  };
}
