import type { DisciplineScoreSummaryRow } from "@/lib/disciplineKpi";
import { escapeHtml, introText, wrap } from "@/lib/emailShell";

// Sent to the EMPLOYEE once, when their manager closes a Discipline
// period — not per dimension scored (see disciplineKpi.ts's
// getDisciplineScoredEmployeeIds comment for why this is batched instead
// of mirroring kpiEmailTemplates.ts's per-action emails).

function scoreRow(s: DisciplineScoreSummaryRow): string {
  const comment = s.comment.trim()
    ? `<div style="margin-top:2px; font-size:13px; color:#6b7280;">${escapeHtml(s.comment)}</div>`
    : "";
  return `
    <tr>
      <td style="padding:8px 0; border-bottom:1px solid #eef0f2; vertical-align:top;">
        <div style="font-size:14px; font-weight:600; color:#111827;">${escapeHtml(s.dimensionLabel)}</div>
        ${comment}
      </td>
      <td style="padding:8px 0; border-bottom:1px solid #eef0f2; text-align:right; white-space:nowrap; vertical-align:top;">
        <span style="font-size:14px; font-weight:700; color:#111827;">${s.score}/5</span>
      </td>
    </tr>`;
}

export function disciplineReviewClosedEmail(periodName: string, scores: DisciplineScoreSummaryRow[]): { subject: string; html: string } {
  const periodSafe = escapeHtml(periodName);
  const rows = scores.map(scoreRow).join("");
  const table = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:4px;">${rows}</table>`;
  return {
    subject: `Discipline review complete: ${periodName}`,
    html: wrap(
      `Your Discipline review for ${periodName} is complete`,
      "Discipline review complete",
      introText(`Your Discipline review for ${periodSafe} is complete. Here's how you were scored:`) + table
    ),
  };
}
