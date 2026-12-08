import { todayMuscat } from "@/lib/time";
import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { canAccessModule, canModule } from "@/lib/orgModules";
import { getPurchaseOrderById } from "@/lib/purchaseOrders";
import { PO_CLOSED_ERROR } from "@/lib/purchaseOrdersDisplay";
import { createVendorInvoice, listVendorInvoicesForPO } from "@/lib/vendorInvoices";
import { getAdminLevelRecipientEmails, sendMailInBackground } from "@/lib/mailer";
import { getEmailsByIds } from "@/lib/users";
import { getDepartmentLeadershipEmails, resolvePurchaseDepartmentId } from "@/lib/orgNotify";
import { expenseApprovalNeededEmail, transactionFromVendorInvoiceEmail } from "@/lib/accountingEmailTemplates";
import { goneMessage } from "@/lib/notFound";
import { withSaveKey } from "@/lib/saveKeyServer";
import { canViewScopedRecord, outsideYourTeams } from "@/lib/recordAccess";
import { glActor, withGlPosting } from "@/lib/gl/postings";
import { moneyDecimalsError } from "@/lib/moneyPrecision";
import { closedPeriodError } from "@/lib/periodClosing";
import { isVatType } from "@/lib/invoicesDisplay";
import { approverEmails, stepsFor } from "@/lib/approvals";

export const runtime = "nodejs";

function parseId(idParam: string): number | null {
  const id = Number(idParam);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role) && !(await canAccessModule(session, "procurement"))) {
    return NextResponse.json({ error: "Only Admins and Super Admins can view this" }, { status: 403 });
  }

  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  const po = await getPurchaseOrderById(id);
  if (!po) return NextResponse.json({ error: goneMessage("purchase order") }, { status: 404 });
  if (!(await canViewScopedRecord(session, po))) return outsideYourTeams("purchase order");

  const invoices = await listVendorInvoicesForPO(id);
  return NextResponse.json({ invoices });
}

// withSaveKey: a retry from the same form after a lost reply gets the first
// reply back instead of creating a second record (lib/saveKeyServer.ts).
export const POST = withSaveKey("vendor-invoice", async (req: NextRequest, { params }: { params: { id: string } }) => {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  // 0.5.90 (A2, phase c): staff with Edit on Procurement record vendor bills;
  // theirs wait for approval and the accountant's check before they post.
  const staff = !isAdminLevel(session.role);
  if (staff && !(await canModule(session, "procurement", "edit"))) {
    return NextResponse.json({ error: "You need Edit on Procurement to log an invoice" }, { status: 403 });
  }

  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  const po = await getPurchaseOrderById(id);
  if (!po) return NextResponse.json({ error: goneMessage("purchase order") }, { status: 404 });
  if (po.status === "closed") return NextResponse.json({ error: PO_CLOSED_ERROR }, { status: 409 });

  const body = await req.json().catch(() => null);
  const invoiceNumber = typeof body?.invoiceNumber === "string" ? body.invoiceNumber.trim() : "";
  const invoiceDate = typeof body?.invoiceDate === "string" && body.invoiceDate ? body.invoiceDate : todayMuscat();
  const amount = typeof body?.amount === "number" ? body.amount : NaN;
  const currency = typeof body?.currency === "string" && body.currency.trim() ? body.currency.trim() : po.currency;
  const dueDate = typeof body?.dueDate === "string" && body.dueDate ? body.dueDate : null;

  if (!Number.isFinite(amount) || amount <= 0) {
    return NextResponse.json({ error: "A positive amount is required" }, { status: 400 });
  }
  const decimalsError = moneyDecimalsError(currency, { Amount: amount });
  if (decimalsError) return NextResponse.json({ error: decimalsError }, { status: 400 });
  const periodError = await closedPeriodError(invoiceDate);
  if (periodError) return NextResponse.json({ error: periodError }, { status: 400 });
  // 0.5.74: the invoice's VAT type; left out = outside scope (no VAT).
  const vatType = body?.vatType === undefined ? "out_of_scope" : body.vatType;
  if (!isVatType(vatType)) return NextResponse.json({ error: "Choose the invoice's VAT" }, { status: 400 });

  const { invoice, transaction } = await withGlPosting(glActor(session), () => createVendorInvoice({
    purchaseOrderId: id,
    invoiceNumber,
    invoiceDate,
    amount,
    currency,
    dueDate,
    createdBy: session.uid,
    vatType,
    recordedBy: { id: session.uid, role: session.role },
  }));

  // 0.5.90: a staff member's bill waits; tell whoever its first step is for.
  if (invoice.status === "pending") {
    const [first] = await stepsFor("expense", [transaction.id]);
    if (first) {
      const { subject, html } = expenseApprovalNeededEmail(transaction, session.username);
      sendMailInBackground({ to: await approverEmails({ kind: first.kind, approverId: first.approver_id }), subject, html });
    }
    return NextResponse.json({ invoice }, { status: 201 });
  }

  // Categorized as "accounting", not "procurement" — this is fundamentally
  // a new-expense notice (same as any other transactionXEmail), just
  // triggered from a Procurement action. Someone who mutes Accounting
  // shouldn't keep hearing about new expenses just because they came from
  // a PO invoice instead of a manual entry. Org structure Phase 6 (confirmed
  // 2026-09-22): also always reaches the poster and the Manager + Director of
  // the department this purchase belongs to — see lib/orgNotify.ts.
  const departmentId = await resolvePurchaseDepartmentId(po.product_id, session.uid);
  const recipients = Array.from(
    new Set([
      ...(await getAdminLevelRecipientEmails("accounting")),
      ...(await getEmailsByIds([session.uid])),
      ...(await getDepartmentLeadershipEmails(departmentId !== null ? [departmentId] : [])),
    ])
  );
  const { subject, html } = transactionFromVendorInvoiceEmail(transaction, po, session.username);
  sendMailInBackground({ to: recipients, subject, html });

  return NextResponse.json({ invoice }, { status: 201 });
});
