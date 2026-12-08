import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { getInvoiceById, markInvoiceSent } from "@/lib/invoices";
import { closedPeriodError } from "@/lib/periodClosing";
import { goneMessage } from "@/lib/notFound";
import { glActor, withGlPosting } from "@/lib/gl/postings";

export const runtime = "nodejs";

function parseId(idParam: string): number | null {
  const id = Number(idParam);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export async function POST(_req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role)) {
    return NextResponse.json({ error: "Only Admins and Super Admins can update invoices" }, { status: 403 });
  }

  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  // 0.5.67: sending posts the invoice on its own date, so that date can't be
  // in a closed period.
  const current = await getInvoiceById(id);
  if (!current) return NextResponse.json({ error: goneMessage("invoice") }, { status: 404 });
  const periodError = await closedPeriodError(String(current.date).slice(0, 10));
  if (periodError) return NextResponse.json({ error: periodError }, { status: 400 });
  const invoice = await withGlPosting(glActor(session), () => markInvoiceSent(id));
  if (!invoice) return NextResponse.json({ error: goneMessage("invoice") }, { status: 404 });
  return NextResponse.json({ invoice });
}
