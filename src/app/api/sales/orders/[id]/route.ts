import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { canAccessModule } from "@/lib/orgModules";
import { getSalesOrderById, updateSalesOrderDraft } from "@/lib/sales";
import { orderErrorResponse, parseOrderBody } from "@/app/api/sales/_shared";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

function parseId(raw: string): number | null {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role) && !(await canAccessModule(session, "sales"))) {
    return NextResponse.json({ error: "Only Admins and Super Admins can view this" }, { status: 403 });
  }
  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const detail = await getSalesOrderById(id);
  if (!detail) return NextResponse.json({ error: goneMessage("sales order") }, { status: 404 });
  return NextResponse.json(detail);
}

export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role)) {
    return NextResponse.json({ error: "Only Admins and Super Admins can edit sales orders" }, { status: 403 });
  }
  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const parsed = parseOrderBody(await req.json().catch(() => null));
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  if (parsed.items.length === 0) return NextResponse.json({ error: "Add at least one line" }, { status: 400 });
  try {
    const found = await updateSalesOrderDraft(id, parsed);
    if (!found) return NextResponse.json({ error: goneMessage("sales order") }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return orderErrorResponse(err);
  }
}
