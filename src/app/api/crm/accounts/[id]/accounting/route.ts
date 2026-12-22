import { NextRequest, NextResponse } from "next/server";
import { getCrmAccount, sendCrmAccountToAccounting } from "@/lib/crm";
import { crmAccess, parseCrmId } from "@/lib/crmRoute";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

// "Send to Accounting" (0.5.113): Accounting sees it from now on, and a
// prospect becomes a customer. Confirming its first sales order does the same.
export async function POST(_req: NextRequest, { params }: { params: { id: string } }) {
  const access = await crmAccess("edit");
  if (!access.ok) return access.response;
  const id = parseCrmId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const current = await getCrmAccount(id);
  if (!current) return NextResponse.json({ error: goneMessage("customer") }, { status: 404 });
  if (current.in_accounting) return NextResponse.json({ error: "Accounting already has this customer" }, { status: 409 });
  const account = await sendCrmAccountToAccounting(id);
  return NextResponse.json({ account });
}
