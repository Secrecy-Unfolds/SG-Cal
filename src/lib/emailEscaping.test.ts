import { describe, expect, it } from "vitest";
import * as accounting from "@/lib/accountingEmailTemplates";
import * as calendar from "@/lib/emailTemplates";
import * as hr from "@/lib/hrEmailTemplates";
import * as inventory from "@/lib/inventoryEmailTemplates";
import * as kpi from "@/lib/kpiEmailTemplates";
import * as plans from "@/lib/planEmailTemplates";
import * as procurement from "@/lib/procurementEmailTemplates";
import * as purchaseOrders from "@/lib/purchaseOrderEmailTemplates";
import * as users from "@/lib/userEmailTemplates";
import { invoiceEmail } from "@/lib/invoicesEmailTemplates";
import { importSummaryEmail } from "@/lib/imports/importEmails";
import { errorReportEmail } from "@/lib/errorReportEmailTemplates";
import { disciplineReviewClosedEmail } from "@/lib/disciplineKpiEmailTemplates";
import * as jobs from "@/lib/jobEmailTemplates";
import * as relations from "@/lib/relationsEmailTemplates";

// 0.5.95: every email escapes its text exactly once. Before, many templates
// escaped names and introText escaped them again ("R&D" arrived as
// "R&amp;amp;D"), and intros with bold text showed literal <strong> tags
// (every leave request and document expiry email). Every email is rendered
// here with a name like "O'Brien & <Co>" in every text field.

const H = "O'Brien & <Co>";
const H_ESCAPED = "O'Brien &amp; &lt;Co&gt;";
// Escaped twice, or markup shown as text.
const GARBLED = ["&amp;amp;", "&amp;lt;", "&amp;gt;", "&amp;ndash;", "&amp;middot;", "&amp;mdash;", "&lt;strong", "&lt;/strong"];

type Email = { subject: string; html: string };
const asAny = <T>(v: T) => v as never;

const tx = asAny({ id: 1, date: "2026-12-06", description: H, category: H, amount: "12.500", currency: "OMR", type: "expense", status: "approved", vat_amount: null, taxable: false });
const po = asAny({ id: 7, vendor_name: H, product_name: H, created_by_username: H, currency: "OMR", unit_price: "10", quantity: 2, quantity_unit: H, shipping_cost: "0", customs_cost: "0", status: "ordered" });
const meeting = {
  id: 1, title: H, description: H, type: "meeting", is_tentative: false, start_at: new Date("2030-01-10T05:00:00Z"), end_at: null,
  created_by: 1, created_by_username: H, created_at: new Date("2030-01-01T05:00:00Z"), assignee_id: null, assignee_username: H,
  status: "pending", attendees: [], requires_deliverable: false,
};
const task = { ...meeting, type: "task", status: "backlog", end_at: new Date("2030-01-10T08:00:00Z") };
const leave = asAny({ id: 1, user_id: 1, username: H, start_date: "2026-12-20", end_date: "2026-12-22", reason: H, status: "approved", leave_type: "annual" });
const item = asAny({ name: H, asset_type: "fixed", currency: "OMR", current_value: "100", location: H, purchase_date: "2026-12-01", quantity: 1, quantity_unit: H });
const goal = { title: H, description: H, target: H, status: "scored", score: 4, score_comment: H, weight: 10 };
const plan = asAny({ name: H, description: H, plan_type: "strategy", start_date: "2026-12-01", created_by_username: H });
const step = asAny({ title: H, description: H, plan_name: H, step_type: "task", start_at: "2026-12-06T05:00:00Z", end_at: "2026-12-06T08:00:00Z" });
const requisition = asAny({ product_name: H, quantity_needed: 2, quantity_unit: H, justification: H, status: "approved" });
const product = asAny({
  name: H, description: H, status: "planning", required_for: H, required_by: "2026-12-31", quantity_needed: 2, quantity_unit: H,
  unit_price: "10", shipping_cost: "1", customs_cost: "1", currency: "OMR",
});
const vendor = asAny({ name: H, country: H, niche: H, pricing: H, payment_terms: H, delivery_period: H, warranty: H, quality_rating: 3 });

const EMAILS: [string, () => Email][] = [
  ["expense needs approval", () => accounting.expenseApprovalNeededEmail(tx, H)],
  ["expense decided", () => accounting.expenseDecidedEmail(tx, H)],
  ["transaction created", () => accounting.transactionCreatedEmail(tx, H)],
  ["transaction deleted", () => accounting.transactionDeletedEmail(tx, H)],
  ["expense from vendor invoice", () => accounting.transactionFromVendorInvoiceEmail(tx, po, H)],
  ["payroll run", () => accounting.payrollRunEmail(asAny({ id: 1, run_month: "2026-11-01" }), 2, { OMR: 1000 }, H)],
  ["payment run", () => accounting.paymentRunEmail("returned", { id: 1, total: "10.000", currency: "OMR", pay_date: "2026-12-06", items: 1 }, H, H)],
  ["event created", () => calendar.eventCreatedEmail(asAny(meeting))],
  ["event updated", () => calendar.eventUpdatedEmail(asAny(meeting), H)],
  ["attendee removed", () => calendar.meetingAttendeeRemovedEmail(asAny(meeting), H)],
  ["event canceled", () => calendar.eventCanceledEmail(asAny(meeting), H)],
  ["meeting cancelled", () => calendar.meetingCancelledEmail(asAny(meeting), H)],
  ["Saturday digest", () => calendar.saturdayDigestEmail(asAny([meeting, task]), 7)],
  ["midnight digest", () => calendar.midnightDigestEmail(asAny([meeting, task]), 24)],
  ["meeting starting soon", () => calendar.meetingStartingSoonEmail(asAny(meeting))],
  ["item overdue", () => calendar.itemOverdueEmail(asAny(task))],
  ["task due soon", () => calendar.taskDueSoonEmail(asAny(task))],
  ["calendar import", () => calendar.importedEventsEmail(H, [{ event: asAny(meeting), change: "added" }])],
  ["leave request", () => hr.leaveRequestSubmittedEmail(leave, { days: 3, remaining: 1, exceedsBalance: true })],
  ["leave decided", () => hr.leaveRequestDecidedEmail(leave, H)],
  ["attendance changed", () => hr.attendanceChangedEmail("edited", asAny({ username: H, work_date: "2026-12-06", check_in_at: "2026-12-06T04:00:00Z", check_out_at: null }), H)],
  ["document expiring", () => hr.documentExpiringEmail(H, "passport", "2027-01-15")],
  ["inventory created", () => inventory.inventoryItemCreatedEmail(item, H)],
  ["inventory updated", () => inventory.inventoryItemUpdatedEmail(item, H)],
  ["inventory deleted", () => inventory.inventoryItemDeletedEmail(item, H)],
  ["inventory from GRN", () => inventory.inventoryItemFromGrnEmail(item, po, H)],
  ["customer invoice", () => invoiceEmail(asAny({ id: 1, invoice_number: H, date: "2026-12-06", due_date: "2026-12-20", currency: "OMR", access_token: "tok" }), asAny([{ description: H, quantity: "1", unit_price: "10", line_amount: "10", vat_amount: "0.5" }]), asAny({ name: H }))],
  ["KPI goal set", () => kpi.kpiGoalSetEmail(asAny(goal), H, H)],
  ["KPI scored", () => kpi.kpiScoredEmail(asAny(goal), H, H)],
  ["KPI import", () => kpi.importedKpisEmail(H, [{ kpi: asAny(goal), periodName: H, change: "added" }])],
  ["plan created", () => plans.planCreatedEmail(plan)],
  ["plan updated", () => plans.planUpdatedEmail(plan, H)],
  ["step overdue", () => plans.stepOverdueEmail(step)],
  ["step upcoming", () => plans.stepUpcomingEmail(step)],
  ["plan deleted", () => plans.planDeletedEmail(plan, H)],
  ["requisition submitted", () => procurement.requisitionSubmittedEmail(requisition, H)],
  ["quotation request (to a vendor)", () => procurement.rfqEmail(product, vendor, H)],
  ["requisition decided", () => procurement.requisitionDecidedEmail(requisition, H)],
  ["product created", () => procurement.productCreatedEmail(product, H)],
  ["preferred vendor changed", () => procurement.preferredVendorChangedEmail(product, vendor, H)],
  ["product updated", () => procurement.productUpdatedEmail(product, H)],
  ["product deleted", () => procurement.productDeletedEmail(product, H)],
  ["vendor added", () => procurement.vendorAddedEmail(product, vendor, H)],
  ["vendor updated", () => procurement.vendorUpdatedEmail(product, vendor, H)],
  ["vendor deleted", () => procurement.vendorDeletedEmail(product, vendor, H)],
  ["purchase order created", () => purchaseOrders.purchaseOrderCreatedEmail(po)],
  ["purchase order status", () => purchaseOrders.purchaseOrderStatusChangedEmail(po, H)],
  ["purchase order (to a vendor)", () => purchaseOrders.purchaseOrderVendorEmail(po, H)],
  ["password reset", () => users.passwordResetEmail(H, "Tmp&<Pw>")],
  ["import summary", () => importSummaryEmail({ area: "Inventory", noun: "item", who: H, added: [H], updated: [] })],
  ["error report", () => errorReportEmail(asAny({ reported_by_username: H, path: H, error_message: H, error_digest: H, created_at: new Date(), user_agent: H, user_message: H }))],
  ["discipline review", () => disciplineReviewClosedEmail(H, asAny([{ dimension: "x", dimensionLabel: H, score: 4, comment: H }]))],
  ["scheduled job failed", () => jobs.jobStepFailedEmail({ jobLabel: H, stepLabel: H, error: H, at: new Date("2026-12-06T20:00:00Z") })],
  ["scheduled job not running", () => jobs.jobStoppedEmail({ jobLabel: H, schedule: H, stops: H, lastRunAt: null })],
  ["investor committed", () => relations.investorCommittedEmail({ investorName: H, roundName: H, amount: "12500.5", currency: "OMR", committedOn: "2026-12-08", byName: H })],
  ["government support approved", () => relations.requestApprovedEmail({ bodyName: H, title: H, amount: "5000", currency: "OMR", decidedOn: "2026-12-08", byName: H })],
  ["obligation due", () => relations.obligationDueEmail({ orgName: H, orgKindLabel: H, kind: "report", title: H, about: H, dueOn: "2026-12-15", phase: "soon" })],
  ["relations follow-up due", () => relations.followUpDueEmail({ orgName: H, orgKindLabel: H, nextStep: H, subject: H, happenedAt: new Date("2026-12-08T06:00:00Z"), dueOn: "2026-12-09", overdue: false })],
];

describe("every email escapes its text once", () => {
  it.each(EMAILS)("%s", (_name, render) => {
    const { subject, html } = render();
    for (const bad of GARBLED) expect(html).not.toContain(bad);
    // Never raw, and readable where it appears.
    expect(html).not.toContain("<Co>");
    expect(html).toContain(H_ESCAPED);
    // Subjects are plain text.
    expect(subject).not.toMatch(/&amp;|&lt;|&gt;/);
  });

  it("covers every email template", () => {
    const modules = [accounting, calendar, hr, inventory, kpi, plans, procurement, purchaseOrders, users, jobs, relations];
    const exported = modules.flatMap((m) => Object.entries(m).filter(([name, v]) => typeof v === "function" && name.endsWith("Email")).map(([name]) => name));
    // The unlock code email has no names in it; it's checked below.
    expect(exported.length + 4).toBe(EMAILS.length + 1);
  });

  it("keeps the bold text bold", () => {
    const leave = EMAILS.find(([n]) => n === "leave request")![1]().html;
    expect(leave).toContain("Working days requested: <strong>3 days</strong> (Sun&ndash;Thu");
    expect(leave).toContain('<strong style="color:#b45309;">This is more than their remaining balance</strong>');
    const expiry = EMAILS.find(([n]) => n === "document expiring")![1]().html;
    expect(expiry).toContain(`${H_ESCAPED}'s <strong>Passport</strong> expires on <strong>`);
    const unlock = users.loginUnlockEmail("123456", 15).html;
    for (const bad of GARBLED) expect(unlock).not.toContain(bad);
  });
});
