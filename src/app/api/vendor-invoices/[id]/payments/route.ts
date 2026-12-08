import { todayMuscat } from "@/lib/time";
import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { canAccessModule } from "@/lib/orgModules";
import { getVendorInvoiceById } from "@/lib/vendorInvoices";
import { getPurchaseOrderById } from "@/lib/purchaseOrders";
import { PO_CLOSED_ERROR } from "@/lib/purchaseOrdersDisplay";
import { createPayment, listPaymentsForInvoice } from "@/lib/vendorPayments";
import { goneMessage } from "@/lib/notFound";
import { withSaveKey } from "@/lib/saveKeyServer";
import { canViewScopedRecord, outsideYourTeams } from "@/lib/recordAccess";
import { glActor, withGlPosting } from "@/lib/gl/postings";
import { moneyDecimalsError } from "@/lib/moneyPrecision";
import { bankAccountError, parseBankAccountId } from "@/lib/financialAccounts";
import { closedPeriodError } from "@/lib/periodClosing";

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

  // A vendor invoice belongs to its purchase order's team or project.
  const invoice = await getVendorInvoiceById(id);
  if (!invoice) return NextResponse.json({ error: goneMessage("vendor invoice") }, { status: 404 });
  const po = await getPurchaseOrderById(invoice.purchase_order_id);
  if (!po) return NextResponse.json({ error: goneMessage("purchase order") }, { status: 404 });
  if (!(await canViewScopedRecord(session, po))) return outsideYourTeams("vendor invoice");

  const payments = await listPaymentsForInvoice(id);
  return NextResponse.json({ payments });
}

// withSaveKey: a retry from the same form after a lost reply gets the first
// reply back instead of creating a second record (lib/saveKeyServer.ts).
export const POST = withSaveKey("vendor-payment", async (req: NextRequest, { params }: { params: { id: string } }) => {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  // 0.5.91 (A3, the user: money goes out through a released payment run).
  if (session.role !== "super_admin") {
    return NextResponse.json({ error: "Payments go through a payment run (Accounting → Payment runs), released by the CEO or the Super Admin; only the Super Admin records one directly" }, { status: 403 });
  }

  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  const invoice = await getVendorInvoiceById(id);
  if (!invoice) return NextResponse.json({ error: goneMessage("vendor invoice") }, { status: 404 });
  const po = await getPurchaseOrderById(invoice.purchase_order_id);
  if (po?.status === "closed") return NextResponse.json({ error: PO_CLOSED_ERROR }, { status: 409 });
  // 0.5.90 (A2): a bill still waiting for approval (or rejected) isn't paid.
  if (invoice.status !== "approved") {
    return NextResponse.json(
      { error: invoice.status === "pending" ? "This bill is still waiting for approval and the accountant's check." : "This bill was rejected." },
      { status: 409 }
    );
  }

  const body = await req.json().catch(() => null);
  const amount = typeof body?.amount === "number" ? body.amount : NaN;
  const date = typeof body?.date === "string" && body.date ? body.date : todayMuscat();
  const method = typeof body?.method === "string" ? body.method.trim() : "";
  const reference = typeof body?.reference === "string" ? body.reference.trim() : "";

  if (!Number.isFinite(amount) || amount <= 0) {
    return NextResponse.json({ error: "A positive amount is required" }, { status: 400 });
  }
  const decimalsError = moneyDecimalsError(invoice.currency, { Amount: amount });
  if (decimalsError) return NextResponse.json({ error: decimalsError }, { status: 400 });
  // 0.5.63: the bank or cash account it was paid from (optional).
  const financialAccountId = parseBankAccountId(body?.financialAccountId);
  const accountError = await bankAccountError(financialAccountId, invoice.currency);
  if (accountError) return NextResponse.json({ error: accountError }, { status: 400 });
  const periodError = await closedPeriodError(date);
  if (periodError) return NextResponse.json({ error: periodError }, { status: 400 });

  const payment = await withGlPosting(glActor(session), () => createPayment({ vendorInvoiceId: id, amount, date, method, reference, financialAccountId, createdBy: session.uid }));
  return NextResponse.json({ payment }, { status: 201 });
});
