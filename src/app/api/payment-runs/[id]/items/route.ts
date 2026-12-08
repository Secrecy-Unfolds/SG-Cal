import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { addPaymentRunItem, paymentRunRoles, removePaymentRunItem } from "@/lib/paymentRuns";
import { paymentRunErrorResponse } from "../../_errors";

export const runtime = "nodejs";

// Adds a payment to a draft run: { kind: "vendor_bill", vendorInvoiceId,
// amount } or { kind: "investor_payout", investmentId, amount }. The
// accountant.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!(await paymentRunRoles(session)).canPrepare) return NextResponse.json({ error: "Only the accountant prepares payment runs" }, { status: 403 });
  const id = Number(params.id);
  const body = await req.json().catch(() => null);
  const kind = body?.kind;
  if (kind !== "vendor_bill" && kind !== "investor_payout") return NextResponse.json({ error: "Choose a bill or an investor payout" }, { status: 400 });
  try {
    await addPaymentRunItem(id, {
      kind,
      vendorInvoiceId: Number(body?.vendorInvoiceId) || undefined,
      investmentId: Number(body?.investmentId) || undefined,
      amount: Number(body?.amount),
    });
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (err) {
    return paymentRunErrorResponse(err);
  }
}

// Removes one: ?itemId=.
export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!(await paymentRunRoles(session)).canPrepare) return NextResponse.json({ error: "Only the accountant prepares payment runs" }, { status: 403 });
  const itemId = Number(req.nextUrl.searchParams.get("itemId"));
  try {
    await removePaymentRunItem(Number(params.id), itemId);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return paymentRunErrorResponse(err);
  }
}
