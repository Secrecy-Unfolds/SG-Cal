import { escapeHtml, introHtml, wrap } from "@/lib/emailShell";
import { formatMuscatDateOnly, formatMuscatDateTime } from "@/lib/time";
import { CRM_BID_DECISION_LABELS, type CrmBidDecision } from "@/lib/crmDisplay";
import { monthName, monthYearLabel } from "@/lib/crmProfileDisplay";

// Customer Relations (0.5.116): a tender's submission deadline, a week ahead
// and on the day, to the opportunity's owner.
export function crmTenderDeadlineEmail(opts: {
  opportunityName: string;
  customerName: string;
  reference: string;
  issuingBody: string;
  deadline: Date;
  decision: CrmBidDecision;
  today: boolean;
}): { subject: string; html: string } {
  const when = formatMuscatDateTime(opts.deadline);
  const row = (label: string, value: string) =>
    `<tr><td style="padding:4px 12px 4px 0; color:#6b7280; font-size:13px; vertical-align:top; white-space:nowrap;">${label}</td>` +
    `<td style="padding:4px 0; color:#111827; font-size:13px;">${escapeHtml(value)}</td></tr>`;
  return {
    subject: `Tender ${opts.today ? "due today" : "due in a week"}: ${opts.opportunityName}`,
    html: wrap(
      `${opts.customerName}: submission ${when}`,
      opts.today ? "Tender submission due today" : "Tender submission in a week",
      introHtml(
        `The tender <strong>${escapeHtml(opts.opportunityName)}</strong> for <strong>${escapeHtml(opts.customerName)}</strong> must be submitted by <strong>${escapeHtml(
          when
        )}</strong>.${opts.decision === "pending" ? " The bid / no-bid decision hasn't been made yet." : ""}`
      ) +
        `<table style="border-collapse:collapse; margin:0 0 14px;">` +
        (opts.reference ? row("Reference", opts.reference) : "") +
        (opts.issuingBody ? row("Issued by", opts.issuingBody) : "") +
        row("Decision", CRM_BID_DECISION_LABELS[opts.decision]) +
        `</table>`
    ),
  };
}

// Customer Relations (0.5.115): a follow-up due, to the opportunity's owner,
// else the customer's owner, else whoever logged it, on the morning it's due.
export function crmFollowUpDueEmail(opts: {
  customerName: string;
  opportunityName: string | null;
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
    subject: `Customer follow-up ${opts.overdue ? "overdue" : "due"}: ${opts.customerName}`,
    html: wrap(
      `${opts.customerName}: ${what}`,
      opts.overdue ? "Follow-up overdue" : "Follow-up due today",
      introHtml(
        `A follow-up with <strong>${escapeHtml(opts.customerName)}</strong> ${opts.overdue ? "was due on" : "is due today,"} <strong>${escapeHtml(
          due
        )}</strong>. Mark it done under Sales &amp; CRM → Follow-ups once it's handled.`
      ) +
        `<table style="border-collapse:collapse; margin:0 0 14px;">` +
        row("Next step", what) +
        (opts.opportunityName ? row("Opportunity", opts.opportunityName) : "") +
        row("From", `${opts.subject}, ${formatMuscatDateTime(opts.happenedAt)}`) +
        `</table>`
    ),
  };
}

// Customer Relations item 8 (0.5.120): a customer starts preparing its
// budget requests within 8 weeks, to the account owner, once per year, so
// our offer gets into their budget.
export function crmBudgetWindowEmail(opts: {
  customerName: string;
  // The first day of the preparation month, "YYYY-MM-01".
  windowStart: string;
  today: string;
  fiscalYearStartMonth: number | null;
  approvalMonth: number | null;
  notes: string;
}): { subject: string; html: string } {
  const when = monthYearLabel(opts.windowStart);
  const weeks = Math.max(1, Math.round((Date.parse(`${opts.windowStart}T00:00:00Z`) - Date.parse(`${opts.today}T00:00:00Z`)) / (7 * 86_400_000)));
  const row = (label: string, value: string) =>
    `<tr><td style="padding:4px 12px 4px 0; color:#6b7280; font-size:13px; vertical-align:top; white-space:nowrap;">${label}</td>` +
    `<td style="padding:4px 0; color:#111827; font-size:13px;">${escapeHtml(value)}</td></tr>`;
  return {
    subject: `Budget window: ${opts.customerName} prepares its budget in ${when}`,
    html: wrap(
      `${opts.customerName}: budget requests from ${when}`,
      "A customer's budget window is coming",
      introHtml(
        `<strong>${escapeHtml(opts.customerName)}</strong> starts preparing its budget requests in <strong>${escapeHtml(when)}</strong>, in about ${weeks} week${
          weeks === 1 ? "" : "s"
        }. To be in their budget, our offer needs to reach them before then. Their fleet, needs and areas are on the customer's page under Sales &amp; CRM → Customers.`
      ) +
        `<table style="border-collapse:collapse; margin:0 0 14px;">` +
        row("Budget prepared", when) +
        (opts.approvalMonth ? row("Approved", monthName(opts.approvalMonth)) : "") +
        (opts.fiscalYearStartMonth ? row("Fiscal year starts", monthName(opts.fiscalYearStartMonth)) : "") +
        (opts.notes ? row("Notes", opts.notes) : "") +
        `</table>`
    ),
  };
}

// Customer Relations item 10 (0.5.121): leads from an event still not
// followed up a week after it ended, to the lead's owner, once.
export function crmLeadFollowUpEmail(opts: {
  eventName: string;
  endedOn: string;
  leads: { person: string; organization: string; interest: string }[];
}): { subject: string; html: string } {
  const ended = formatMuscatDateOnly(new Date(`${opts.endedOn}T00:00:00+04:00`));
  const n = opts.leads.length;
  const items = opts.leads
    .map(
      (l) =>
        `<li style="margin:0 0 6px; font-size:13px; color:#111827;"><strong>${escapeHtml(l.person)}</strong>${
          l.organization ? `, ${escapeHtml(l.organization)}` : ""
        }${l.interest ? `<br><span style="color:#6b7280;">Interested in: ${escapeHtml(l.interest)}</span>` : ""}</li>`
    )
    .join("");
  return {
    subject: `${n} lead${n === 1 ? "" : "s"} from ${opts.eventName} not followed up yet`,
    html: wrap(
      `${n} lead${n === 1 ? "" : "s"} from ${opts.eventName} still waiting`,
      "Leads waiting for a follow-up",
      introHtml(
        `${n === 1 ? "This lead" : `These ${n} leads`} from <strong>${escapeHtml(opts.eventName)}</strong> (ended ${escapeHtml(
          ended
        )}) ${n === 1 ? "hasn't" : "haven't"} been followed up yet. Get in touch, then mark each one Contacted or Converted under Sales &amp; CRM → Events.`
      ) + `<ul style="margin:0 0 14px; padding-left:18px;">${items}</ul>`
    ),
  };
}

// Customer Relations item 11 (0.5.124): a partner's agreement ends within
// 60 days, to the partner's account owner, once per end date.
export function crmPartnerRenewalEmail(opts: {
  partnerName: string;
  kindLabel: string;
  // "YYYY-MM-DD"
  endsOn: string;
  today: string;
  territories: string[];
  openDeals: number;
}): { subject: string; html: string } {
  const ends = formatMuscatDateOnly(new Date(`${opts.endsOn}T00:00:00+04:00`));
  const days = Math.max(0, Math.round((Date.parse(`${opts.endsOn}T00:00:00Z`) - Date.parse(`${opts.today}T00:00:00Z`)) / 86_400_000));
  const row = (label: string, value: string) =>
    `<tr><td style="padding:4px 12px 4px 0; color:#6b7280; font-size:13px; vertical-align:top; white-space:nowrap;">${label}</td>` +
    `<td style="padding:4px 0; color:#111827; font-size:13px;">${escapeHtml(value)}</td></tr>`;
  return {
    subject: `Partner agreement ends ${days === 0 ? "today" : `in ${days} day${days === 1 ? "" : "s"}`}: ${opts.partnerName}`,
    html: wrap(
      `${opts.partnerName}: agreement ends ${ends}`,
      "A partner agreement is ending",
      introHtml(
        `The agreement with <strong>${escapeHtml(opts.partnerName)}</strong> ends on <strong>${escapeHtml(ends)}</strong>. Renew it, or let it end: once it has ended, the partner can't be put on new deals. Its agreement is on the partner's page under Sales &amp; CRM → Customers.`
      ) +
        `<table style="border-collapse:collapse; margin:0 0 14px;">` +
        row("Partner", opts.kindLabel) +
        (opts.territories.length > 0 ? row("Territory", opts.territories.join(", ")) : "") +
        row("Open deals it's on", String(opts.openDeals)) +
        `</table>`
    ),
  };
}
