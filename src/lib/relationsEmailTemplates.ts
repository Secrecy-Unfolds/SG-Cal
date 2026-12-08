import { escapeHtml, introHtml, introText, wrap } from "@/lib/emailShell";
import { groupedAmount } from "@/lib/relationsDisplay";
import { formatMuscatDateOnly, formatMuscatDateTime } from "@/lib/time";

// Investor & Government Relations (0.5.101): a follow-up due, to the
// relationship owner (or whoever logged it), on the morning it's due.
export function followUpDueEmail(opts: {
  orgName: string;
  orgKindLabel: string;
  nextStep: string;
  subject: string;
  happenedAt: Date;
  dueOn: string;
  overdue: boolean;
}): { subject: string; html: string } {
  const due = formatMuscatDateOnly(new Date(`${opts.dueOn}T00:00:00+04:00`));
  const what = opts.nextStep || `Follow up on "${opts.subject}"`;
  const row = (label: string, value: string) =>
    `<tr><td style="padding:4px 12px 4px 0; color:#6b7280; font-size:13px; vertical-align:top; white-space:nowrap;">${label}</td>` +
    `<td style="padding:4px 0; color:#111827; font-size:13px;">${escapeHtml(value)}</td></tr>`;
  return {
    subject: `Follow-up ${opts.overdue ? "overdue" : "due"}: ${opts.orgName}`,
    html: wrap(
      `${opts.orgName}: ${what}`,
      opts.overdue ? "Follow-up overdue" : "Follow-up due today",
      introHtml(
        `A follow-up with <strong>${escapeHtml(opts.orgName)}</strong> (${escapeHtml(opts.orgKindLabel.toLowerCase())}) ${
          opts.overdue ? "was due on" : "is due today,"
        } <strong>${escapeHtml(due)}</strong>. Mark it done under Investor &amp; Government Relations → Follow-ups once it's handled.`
      ) +
        `<table style="border-collapse:collapse; margin:0 0 14px;">` +
        row("Next step", what) +
        row("From", `${opts.subject}, ${formatMuscatDateTime(opts.happenedAt)}`) +
        `</table>`
    ),
  };
}

// Funding rounds (0.5.102): an investor committed, to the accountant (Approve
// on Accounting, else the Super Admins), who records the money in Accounting
// when it arrives. Says no more than Accounting needs.
export function investorCommittedEmail(opts: {
  investorName: string;
  roundName: string;
  amount: string;
  currency: string;
  committedOn: string;
  byName: string;
}): { subject: string; html: string } {
  const figure = `${groupedAmount(opts.amount, opts.currency)} ${opts.currency}`;
  const when = formatMuscatDateOnly(new Date(`${opts.committedOn}T00:00:00+04:00`));
  return {
    subject: `Investment committed: ${opts.investorName}, ${figure}`,
    html: wrap(
      `${opts.investorName} committed ${figure} to the ${opts.roundName} round`,
      "Investment committed",
      introHtml(
        `<strong>${escapeHtml(opts.investorName)}</strong> committed <strong>${escapeHtml(figure)}</strong> to the ${escapeHtml(
          opts.roundName
        )} round on ${escapeHtml(when)} (recorded by ${escapeHtml(opts.byName)}).`
      ) +
        introText(
          `When the money arrives, record it under Accounting → Capital → Investors, against ${opts.investorName}. The Investor & Government Relations team then links it to the round.`
        )
    ),
  };
}

// Government requests (0.5.103): a request approved with an amount, to the
// accountant, who records the support when it arrives.
export function requestApprovedEmail(opts: {
  bodyName: string;
  title: string;
  amount: string;
  currency: string;
  decidedOn: string;
  byName: string;
}): { subject: string; html: string } {
  const figure = `${groupedAmount(opts.amount, opts.currency)} ${opts.currency}`;
  const when = formatMuscatDateOnly(new Date(`${opts.decidedOn}T00:00:00+04:00`));
  return {
    subject: `Government support approved: ${opts.bodyName}, ${figure}`,
    html: wrap(
      `${opts.bodyName} approved ${figure}`,
      "Government support approved",
      introHtml(
        `<strong>${escapeHtml(opts.bodyName)}</strong> approved <strong>${escapeHtml(figure)}</strong> for &ldquo;${escapeHtml(
          opts.title
        )}&rdquo; on ${escapeHtml(when)} (recorded by ${escapeHtml(opts.byName)}).`
      ) +
        introText(
          `When it arrives, record it under Accounting → Capital → Government support, against ${opts.bodyName}. The Investor & Government Relations team then links it to the request.`
        )
    ),
  };
}

// Obligations (0.5.103): a report, milestone or condition coming due (a week
// ahead), due today, or overdue, to its owner.
export function obligationDueEmail(opts: {
  orgName: string;
  orgKindLabel: string;
  kind: "report" | "milestone" | "condition";
  title: string;
  about: string | null;
  dueOn: string;
  phase: "soon" | "today" | "overdue";
}): { subject: string; html: string } {
  const due = formatMuscatDateOnly(new Date(`${opts.dueOn}T00:00:00+04:00`));
  const what = { report: "Report owed", milestone: "Milestone", condition: "Condition" }[opts.kind];
  const lead = { soon: "Due in a week", today: "Due today", overdue: "Overdue" }[opts.phase];
  return {
    subject: `${lead}: ${opts.title} (${opts.orgName})`,
    html: wrap(
      `${what} for ${opts.orgName}, due ${due}`,
      `${what}: ${lead.toLowerCase()}`,
      introHtml(
        `<strong>${escapeHtml(opts.title)}</strong> for <strong>${escapeHtml(opts.orgName)}</strong> (${escapeHtml(
          opts.orgKindLabel.toLowerCase()
        )}${opts.about ? `, ${escapeHtml(opts.about)}` : ""}) ${opts.phase === "overdue" ? "was due on" : "is due on"} <strong>${escapeHtml(due)}</strong>.`
      ) + introText("Mark it done under Investor & Government Relations once it's handled.")
    ),
  };
}
