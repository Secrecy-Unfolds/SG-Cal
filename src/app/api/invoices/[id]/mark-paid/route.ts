import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { getInvoiceById, markInvoicePaid } from "@/lib/invoices";
import { closedPeriodError } from "@/lib/periodClosing";
import { toMuscatDateInput } from "@/lib/time";
import { bankAccountError, parseBankAccountId } from "@/lib/financialAccounts";
import { goneMessage } from "@/lib/notFound";
import { glActor, withGlPosting } from "@/lib/gl/postings";

export const runtime = "nodejs";

function parseId(idParam: string): number | null {
  const id = Number(idParam);
  return Number.isInteger(id) && id > 0 ? id : null;
}

// Auto-posts an Accounting income transaction — see markInvoicePaid() in
// lib/invoices.ts. Any Admin-level can mark an invoice paid, no extra
// approval gate (confirmed 2026-09-16 — this is revenue, not spend).
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role)) {
    return NextResponse.json({ error: "Only Admins and Super Admins can update invoices" }, { status: 403 });
  }

  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  // 0.5.63: the bank or cash account it was paid into (optional), in the
  // invoice's currency.
  // 0.5.67: the payment posts today (Muscat), which can't be in a closed
  // period.
  const periodError = await closedPeriodError(toMuscatDateInput(new Date()));
  if (periodError) return NextResponse.json({ error: periodError }, { status: 400 });
  const body = await req.json().catch(() => null);
  const financialAccountId = parseBankAccountId(body?.financialAccountId);
  if (financialAccountId !== null) {
    const current = await getInvoiceById(id);
    if (!current) return NextResponse.json({ error: goneMessage("invoice") }, { status: 404 });
    const accountError = await bankAccountError(financialAccountId, current.currency);
    if (accountError) return NextResponse.json({ error: accountError }, { status: 400 });
  }
  const invoice = await withGlPosting(glActor(session), () =>
    markInvoicePaid(id, financialAccountId, { id: session.uid, username: session.username })
  );
  if (!invoice) return NextResponse.json({ error: goneMessage("invoice") }, { status: 404 });
  return NextResponse.json({ invoice });
}
