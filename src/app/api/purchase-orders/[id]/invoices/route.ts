import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { canAccessModule } from "@/lib/orgModules";
import { getPurchaseOrderById } from "@/lib/purchaseOrders";
import { PO_CLOSED_ERROR } from "@/lib/purchaseOrdersDisplay";
import { createVendorInvoice, listVendorInvoicesForPO } from "@/lib/vendorInvoices";
import { getAdminLevelRecipientEmails, sendMailInBackground } from "@/lib/mailer";
import { getEmailsByIds } from "@/lib/users";
import { getDepartmentLeadershipEmails, resolvePurchaseDepartmentId } from "@/lib/orgNotify";
import { transactionFromVendorInvoiceEmail } from "@/lib/accountingEmailTemplates";
import { goneMessage } from "@/lib/notFound";
import { withSaveKey } from "@/lib/saveKeyServer";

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

  const invoices = await listVendorInvoicesForPO(id);
  return NextResponse.json({ invoices });
}

// withSaveKey: a retry from the same form after a lost reply gets the first
// reply back instead of creating a second record (lib/saveKeyServer.ts).
export const POST = withSaveKey("vendor-invoice", async (req: NextRequest, { params }: { params: { id: string } }) => {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role)) {
    return NextResponse.json({ error: "Only Admins and Super Admins can log an invoice" }, { status: 403 });
  }

  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  const po = await getPurchaseOrderById(id);
  if (!po) return NextResponse.json({ error: goneMessage("purchase order") }, { status: 404 });
  if (po.status === "closed") return NextResponse.json({ error: PO_CLOSED_ERROR }, { status: 409 });

  const body = await req.json().catch(() => null);
  const invoiceNumber = typeof body?.invoiceNumber === "string" ? body.invoiceNumber.trim() : "";
  const invoiceDate = typeof body?.invoiceDate === "string" && body.invoiceDate ? body.invoiceDate : new Date().toISOString().slice(0, 10);
  const amount = typeof body?.amount === "number" ? body.amount : NaN;
  const currency = typeof body?.currency === "string" && body.currency.trim() ? body.currency.trim() : po.currency;
  const dueDate = typeof body?.dueDate === "string" && body.dueDate ? body.dueDate : null;

  if (!Number.isFinite(amount) || amount <= 0) {
    return NextResponse.json({ error: "A positive amount is required" }, { status: 400 });
  }

  const { invoice, transaction } = await createVendorInvoice({
    purchaseOrderId: id,
    invoiceNumber,
    invoiceDate,
    amount,
    currency,
    dueDate,
    createdBy: session.uid,
  });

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
