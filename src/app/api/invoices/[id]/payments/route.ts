import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { getInvoiceById, recordInvoicePayment } from "@/lib/invoices";
import { bankAccountError, parseBankAccountId } from "@/lib/financialAccounts";
import { closedPeriodError } from "@/lib/periodClosing";
import { moneyDecimalsError } from "@/lib/moneyPrecision";
import { formatMoney } from "@/lib/procurementDisplay";
import { goneMessage } from "@/lib/notFound";
import { glActor, withGlPosting } from "@/lib/gl/postings";
import { withSaveKey } from "@/lib/saveKeyServer";
import { toMuscatDateInput } from "@/lib/time";

export const runtime = "nodejs";

function parseId(idParam: string): number | null {
  const id = Number(idParam);
  return Number.isInteger(id) && id > 0 ? id : null;
}

// A payment towards a customer invoice (0.5.69, A4 part 1): part or all of
// what's still due, on a date, into a bank or cash account. Admin-level, like
// Mark paid. See recordInvoicePayment() in lib/invoices.ts.
export const POST = withSaveKey("invoice-payment", async (req: NextRequest, { params }: { params: { id: string } }) => {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role)) {
    return NextResponse.json({ error: "Only Admins and Super Admins can record payments" }, { status: 403 });
  }
  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const invoice = await getInvoiceById(id);
  if (!invoice) return NextResponse.json({ error: goneMessage("invoice") }, { status: 404 });

  const body = await req.json().catch(() => null);
  const amount = typeof body?.amount === "number" ? body.amount : NaN;
  if (!Number.isFinite(amount) || amount <= 0) {
    return NextResponse.json({ error: "A positive amount is required" }, { status: 400 });
  }
  const date = typeof body?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : toMuscatDateInput(new Date());
  const note = typeof body?.note === "string" ? body.note.slice(0, 120) : "";
  const decimalsError = moneyDecimalsError(invoice.currency, { Amount: amount });
  if (decimalsError) return NextResponse.json({ error: decimalsError }, { status: 400 });
  const financialAccountId = parseBankAccountId(body?.financialAccountId);
  const accountError = await bankAccountError(financialAccountId, invoice.currency);
  if (accountError) return NextResponse.json({ error: accountError }, { status: 400 });
  const periodError = await closedPeriodError(date);
  if (periodError) return NextResponse.json({ error: periodError }, { status: 400 });

  const actor = { id: session.uid, username: session.username };
  const result = await withGlPosting(glActor(session), () =>
    recordInvoicePayment(id, { amount, date, financialAccountId, note, actor })
  );
  if (!result.ok) {
    switch (result.error) {
      case "GONE":
        return NextResponse.json({ error: goneMessage("invoice") }, { status: 404 });
      case "PAID":
      case "NOTHING_DUE":
        return NextResponse.json({ error: "This invoice is already paid in full" }, { status: 409 });
      case "OVERPAY":
        return NextResponse.json(
          { error: `That's more than is still due (${formatMoney(result.due ?? 0, result.currency ?? invoice.currency)})` },
          { status: 400 }
        );
    }
  }
  return NextResponse.json({ invoice: await getInvoiceById(id) }, { status: 201 });
});
