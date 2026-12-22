import { refusedDeleteMessage } from "@/lib/inUse";
import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { deleteCustomer, getAccountingCustomerById, updateCustomer } from "@/lib/customers";
import { goneMessage } from "@/lib/notFound";
import { glActor, withGlPosting } from "@/lib/gl/postings";
import { normalizeVatin } from "@/lib/settings";

export const runtime = "nodejs";

function parseId(idParam: string): number | null {
  const id = Number(idParam);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role)) {
    return NextResponse.json({ error: "Only Admins and Super Admins can edit customers" }, { status: 403 });
  }

  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  const body = await req.json().catch(() => null);
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const contact = typeof body?.contact === "string" ? body.contact.trim() : "";
  const email = typeof body?.email === "string" ? body.email.trim() : "";
  const address = typeof body?.address === "string" ? body.address.trim() : "";
  // 0.5.75: the customer's VATIN (optional).
  const vatin = normalizeVatin(body?.vatin);
  if (vatin === null) {
    return NextResponse.json({ error: "The VAT number can have letters, digits, spaces and hyphens, up to 30" }, { status: 400 });
  }

  if (!name) return NextResponse.json({ error: "Name is required" }, { status: 400 });

  // 0.5.113: a prospect Sales hasn't handed over isn't Accounting's.
  if (!(await getAccountingCustomerById(id))) return NextResponse.json({ error: goneMessage("customer") }, { status: 404 });
  const customer = await updateCustomer(id, { name, contact, email, address, vatin });
  if (!customer) return NextResponse.json({ error: goneMessage("customer") }, { status: 404 });
  return NextResponse.json({ customer });
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role)) {
    return NextResponse.json({ error: "Only Admins and Super Admins can delete customers" }, { status: 403 });
  }

  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  if (!(await getAccountingCustomerById(id))) return NextResponse.json({ error: goneMessage("customer") }, { status: 404 });
  let outcome: "deleted" | "hidden";
  try {
    outcome = await withGlPosting(glActor(session), () => deleteCustomer(id));
  } catch (err) {
    // Records still under it (0.5.97, lib/inUse.ts).
    const refused = refusedDeleteMessage(err, "customer");
    if (refused) return NextResponse.json({ error: refused }, { status: 409 });
    throw err;
  }
  // "hidden": Sales keeps it (people, its profile); it's only off this list.
  return NextResponse.json({ ok: true, outcome });
}
