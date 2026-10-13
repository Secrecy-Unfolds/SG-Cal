import { escapeHtml, introText, wrap } from "@/lib/emailShell";
import type { ErrorReportRow } from "@/lib/errorReports";
import { formatMuscatDateTime } from "@/lib/time";

export function errorReportEmail(report: ErrorReportRow): { subject: string; html: string } {
  const who = report.reported_by_username ? escapeHtml(report.reported_by_username) : "An unknown user";

  const row = (label: string, value: string) =>
    `<tr><td style="padding:3px 0; width:110px; color:#6b7280; vertical-align:top;">${label}</td><td style="padding:3px 0; color:#111827;">${value}</td></tr>`;

  const details = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 14px; font-size:13px;">
      ${row("Reported by", who)}
      ${row("Page", escapeHtml(report.path ?? "—"))}
      ${row("Error", escapeHtml(report.error_message))}
      ${report.error_digest ? row("Ref", `<span style="font-family:monospace;">${escapeHtml(report.error_digest)}</span>`) : ""}
      ${row("Time", escapeHtml(formatMuscatDateTime(report.created_at)))}
      ${row("Browser", escapeHtml(report.user_agent ?? "—"))}
    </table>`;

  const userNote = report.user_message?.trim()
    ? `<div style="margin:14px 0 0; padding:12px 14px; background:#f9fafb; border-left:3px solid #00e676; font-size:13px; color:#111827; white-space:pre-wrap;">${escapeHtml(
        report.user_message.trim()
      )}</div>`
    : "";

  return {
    subject: `Issue reported: ${report.error_message.slice(0, 80)}`,
    html: wrap(
      `${who} reported an issue`,
      "Issue reported",
      introText(`${who} just reported an error from the app.`) + details + userNote
    ),
  };
}
