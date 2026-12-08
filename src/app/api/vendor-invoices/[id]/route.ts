import { refusedDeleteMessage } from "@/lib/inUse";
import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { deleteVendorInvoice, getVendorInvoiceById } from "@/lib/vendorInvoices";
import { goneMessage } from "@/lib/notFound";
import { glActor, withGlPosting } from "@/lib/gl/postings";

export const runtime = "nodejs";

function parseId(idParam: string): number | null {
  const id = Number(idParam);
  return Number.isInteger(id) && id > 0 ? id : null;
}

// Doesn't delete the posted transaction — see vendorInvoices.ts's
// deleteVendorInvoice() comment.
export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role)) {
    return NextResponse.json({ error: "Only Admins and Super Admins can delete this" }, { status: 403 });
  }

  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  const existing = await getVendorInvoiceById(id);
  if (!existing) return NextResponse.json({ error: goneMessage("vendor invoice") }, { status: 404 });

  try {
    await withGlPosting(glActor(session), () => deleteVendorInvoice(id));
  } catch (err) {
    // Records still under it (0.5.97, lib/inUse.ts).
    const refused = refusedDeleteMessage(err, "vendor bill");
    if (refused) return NextResponse.json({ error: refused }, { status: 409 });
    throw err;
  }
  return NextResponse.json({ ok: true });
}
