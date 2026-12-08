import type { KpiRow } from "@/lib/kpi";
import { escapeHtml, introText, wrap } from "@/lib/emailShell";

// Sent to the EMPLOYEE when a manager (or Admin) sets a new KPI goal for
// them, or scores one — both personal "about your own record" emails, not
// category-gated, same as HR's leave/attendance emails
// (hrEmailTemplates.ts). docs/erp-v5-roadmap.md's last open KPI question.

const KPI_COLOR = "#0891b2";

function kpiCard(k: KpiRow, periodName: string): string {
  const target = k.target.trim()
    ? `<div style="margin-top:6px; font-size:13px; color:#4b5563;">Target: ${escapeHtml(k.target)}</div>`
    : "";
  const weight = k.weight !== null ? `<div style="margin-top:4px; font-size:12px; color:#6b7280;">Weight: ${k.weight}</div>` : "";
  const score =
    k.status === "scored"
      ? `<div style="margin-top:8px; font-size:14px; color:#111827;"><strong>Score: ${k.score}/5</strong>${
          k.score_comment ? ` &mdash; ${escapeHtml(k.score_comment)}` : ""
        }</div>`
      : "";
  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 14px;">
      <tr>
        <td style="width:4px; background:${KPI_COLOR}; border-radius:4px; font-size:0;">&nbsp;</td>
        <td style="padding:2px 0 12px 14px;">
          <div style="font-size:15px; font-weight:600; color:#111827;">${escapeHtml(k.title)}</div>
          <div style="font-size:13px; color:#6b7280; margin-top:2px;">${escapeHtml(periodName)}</div>
          ${
            k.description.trim()
              ? `<div style="margin-top:6px; font-size:13px; line-height:1.5; color:#4b5563; white-space:pre-wrap;">${escapeHtml(
                  k.description
                )}</div>`
              : ""
          }
          ${target}
          ${weight}
          ${score}
        </td>
      </tr>
    </table>`;
}

export function kpiGoalSetEmail(k: KpiRow, periodName: string, who: string): { subject: string; html: string } {
  return {
    subject: `New KPI goal: ${k.title}`,
    html: wrap(
      `${who} set a new KPI goal for you`,
      "New KPI goal",
      introText(`${who} set a new KPI goal for you:`) + kpiCard(k, periodName)
    ),
  };
}

export function kpiScoredEmail(k: KpiRow, periodName: string, who: string): { subject: string; html: string } {
  return {
    subject: `KPI scored: ${k.title}`,
    html: wrap(
      `${who} scored your KPI goal`,
      "KPI goal scored",
      introText(`${who} scored this KPI goal of yours:`) + kpiCard(k, periodName)
    ),
  };
}

// A CSV import's summary for one employee (0.5.16, docs/erp-v6-roadmap.md
// "Imports"): one email listing every goal the import set or changed for
// them, instead of one "New KPI goal" email per row (scoped 2026-11-22).
export type ImportedKpiNotice = { kpi: KpiRow; periodName: string; change: "added" | "updated" };

export function importedKpisEmail(who: string, notices: ImportedKpiNotice[]): { subject: string; html: string } {
  const added = notices.filter((n) => n.change === "added");
  const updated = notices.filter((n) => n.change === "updated");
  const section = (heading: string, items: ImportedKpiNotice[]) =>
    items.length === 0
      ? ""
      : `<div style="margin:18px 0 8px; font-size:12px; font-weight:700; letter-spacing:0.4px; text-transform:uppercase; color:#6b7280;">${heading} (${items.length})</div>` +
        items.map((n) => kpiCard(n.kpi, n.periodName)).join("");
  const total = notices.length;
  return {
    subject: `KPI goals: ${total} from ${who}'s import`,
    html: wrap(
      `${who} set or changed ${total} KPI goal${total === 1 ? "" : "s"} for you`,
      "KPI goals",
      introText(`${who} imported KPI goals. These are yours:`) + section("New goals", added) + section("Changed goals", updated)
    ),
  };
}
