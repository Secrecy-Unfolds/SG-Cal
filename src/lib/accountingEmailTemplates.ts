import type { AccountingTransactionRow, PayrollRunRow } from "@/lib/accounting";
import type { PurchaseOrderRow } from "@/lib/purchaseOrders";
import { escapeHtml, introHtml, introText, wrap } from "@/lib/emailShell";
import { formatMoney } from "@/lib/procurementDisplay";
import { formatMuscat, formatMuscatDateOnly } from "@/lib/time";

const EXPENSE_COLOR = "#dc2626";
const INCOME_COLOR = "#16a34a";

// The amount, with the VAT and what's paid when the row is taxable (0.5.58:
// the approval threshold is checked against that total).
function amountLine(t: AccountingTransactionRow): string {
  const vat = t.taxable && t.vat_amount ? parseFloat(t.vat_amount) : 0;
  if (!(vat > 0)) return formatMoney(t.amount, t.currency);
  const total = parseFloat(t.amount) + vat;
  return `${formatMoney(total, t.currency)} (${formatMoney(t.amount, t.currency)} + VAT ${formatMoney(vat, t.currency)})`;
}

function transactionCard(t: AccountingTransactionRow): string {
  const color = t.type === "income" ? INCOME_COLOR : EXPENSE_COLOR;
  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 14px;">
      <tr>
        <td style="width:4px; background:${color}; border-radius:4px; font-size:0;">&nbsp;</td>
        <td style="padding:2px 0 12px 14px;">
          <div style="font-size:15px; font-weight:600; color:#111827;">${escapeHtml(t.description || t.category || "Transaction")}</div>
          <div style="font-size:13px; color:#6b7280; margin-top:2px;">${formatMuscatDateOnly(new Date(t.date))}${
    t.category ? ` &middot; ${escapeHtml(t.category)}` : ""
  }</div>
          <div style="margin-top:6px; font-size:14px; font-weight:600; color:#111827;">${escapeHtml(amountLine(t))}</div>
        </td>
      </tr>
    </table>`;
}

// Sent to Super Admins when a manual expense over the approval threshold
// (or in an unconvertible currency) is created — see
// lib/accounting.ts's createTransaction()/decideTransactionStatus().
export function expenseApprovalNeededEmail(t: AccountingTransactionRow, submittedBy: string): { subject: string; html: string } {
  return {
    subject: `Expense needs approval: ${t.description || t.category || "Expense"}`,
    html: wrap(
      `${submittedBy} submitted an expense that needs your approval`,
      "Expense needs approval",
      introText(`${submittedBy} submitted this expense, which is over an approval threshold and needs your decision (Approvals in the app):`) +
        transactionCard(t)
    ),
  };
}

export function expenseDecidedEmail(t: AccountingTransactionRow, who: string): { subject: string; html: string } {
  const verb = t.status === "approved" ? "approved" : "rejected";
  return {
    subject: `Expense ${verb}`,
    html: wrap(
      `${who} ${verb} your expense`,
      `Expense ${verb}`,
      introText(`${who} ${verb} this expense:`) + transactionCard(t)
    ),
  };
}

// Sent to Admin-level accounts when a manual entry posts immediately —
// income (never needs approval) or an expense that either cleared the
// threshold check or came from a Super Admin's own authority. Entries that
// go pending instead trigger expenseApprovalNeededEmail above, not this one.
export function transactionCreatedEmail(t: AccountingTransactionRow, who: string): { subject: string; html: string } {
  const noun = t.type === "income" ? "income" : "expense";
  return {
    subject: `New ${noun} logged: ${t.description || t.category || noun}`,
    html: wrap(
      `${who} logged a new ${noun} in Accounting`,
      `${noun === "income" ? "Income" : "Expense"} logged`,
      introText(`${who} added this ${noun} to the Ledger:`) + transactionCard(t)
    ),
  };
}

export function transactionDeletedEmail(t: AccountingTransactionRow, who: string): { subject: string; html: string } {
  const noun = t.type === "income" ? "income" : "expense";
  return {
    subject: `Removed ${noun}: ${t.description || t.category || noun}`,
    html: wrap(
      `${who} removed a ${noun} from the Ledger`,
      `${noun === "income" ? "Income" : "Expense"} removed`,
      introText(`${who} removed this ${noun} from the Ledger. It was:`) + transactionCard(t)
    ),
  };
}

// Sent when a Vendor Invoice auto-posts its linked expense — v2
// Procurement workflow Phase 2 decoupled this from the PO's own status
// (see lib/vendorInvoices.ts) — same "no one filled out a form" framing
// as inventoryItemFromGrnEmail.
export function transactionFromVendorInvoiceEmail(
  t: AccountingTransactionRow,
  po: PurchaseOrderRow,
  who: string
): { subject: string; html: string } {
  return {
    subject: `Expense posted from invoice on PO #${po.id}: ${t.description || t.category || "Expense"}`,
    html: wrap(
      `Logging an invoice on PO #${po.id} posted a new Accounting expense`,
      "Expense auto-posted",
      introText(
        `${who} logged a vendor invoice against Purchase Order #${po.id} (${po.vendor_name}), which automatically posted this expense:`
      ) + transactionCard(t)
    ),
  };
}

// Org structure Phase 6 (confirmed 2026-09-22): the last of the three
// silent auto-postings flagged in erp-v3-roadmap.md now emails someone.
// Deliberately a whole-run summary, not a per-employee breakdown — the
// roadmap's own note left "whole run vs. per-employee lines" as an open
// question, moved to erp-v4-roadmap.md; this stays neutral rather than
// pre-deciding it. `totalsByCurrency` can list more than one line since
// salaries aren't all necessarily set in the same currency.
export function payrollRunEmail(
  run: PayrollRunRow,
  employeesPaid: number,
  totalsByCurrency: Record<string, number>,
  who: string
): { subject: string; html: string } {
  const monthLabel = formatMuscat(new Date(run.run_month), { month: "long", year: "numeric" });
  const totalsList = Object.entries(totalsByCurrency)
    .map(([currency, amount]) => `<strong>${escapeHtml(formatMoney(amount, currency))}</strong>`)
    .join(" + ");
  return {
    subject: `Payroll run: ${monthLabel}`,
    html: wrap(
      `${who} ran payroll for ${monthLabel}`,
      "Payroll run",
      introHtml(
        `${escapeHtml(who)} ran payroll for <strong>${escapeHtml(monthLabel)}</strong> — ${employeesPaid} employee${
          employeesPaid === 1 ? "" : "s"
        } paid, ${totalsList || "nothing to post"} posted to the Ledger as expense transactions.`
      )
    ),
  };
}

// 0.5.91 (A3): a payment run moving on: submitted (to the CEO and the Super
// Admins), returned or released (to the accountant who prepared it).
export function paymentRunEmail(
  what: "submitted" | "returned" | "released",
  run: { id: number; total: string; currency: string; pay_date: string; items: number },
  who: string,
  comment = ""
): { subject: string; html: string } {
  // introText escapes the text itself.
  const summary = `Payment run #${run.id}: ${run.items} payment${run.items === 1 ? "" : "s"}, ${run.total} ${run.currency}, paid ${run.pay_date}`;
  const text =
    what === "submitted"
      ? `${who} submitted a payment run for your release (Approvals in the app). ${summary}.`
      : what === "returned"
        ? `${who} returned your payment run to draft: ${comment}. ${summary}.`
        : `${who} released your payment run; its payments are recorded and posted. Make the transfers in the bank. ${summary}.`;
  const title = what === "submitted" ? "Payment run to release" : what === "returned" ? "Payment run returned" : "Payment run released";
  return { subject: `${title}: #${run.id}`, html: wrap(title, title, introText(text)) };
}
