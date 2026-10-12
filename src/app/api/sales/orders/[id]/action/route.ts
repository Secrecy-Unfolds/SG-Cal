import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { applySalesOrderAction, type SalesOrderAction } from "@/lib/sales";
import { orderErrorResponse } from "@/app/api/sales/_shared";

export const runtime = "nodejs";

const ACTIONS: SalesOrderAction[] = ["confirm", "cancel", "invoice"];

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role)) {
    return NextResponse.json({ error: "Only Admins and Super Admins can change sales orders" }, { status: 403 });
  }
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const body = (await req.json().catch(() => null)) as { action?: unknown } | null;
  const action = body?.action;
  if (typeof action !== "string" || !ACTIONS.includes(action as SalesOrderAction)) {
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  }
  try {
    await applySalesOrderAction(id, action as SalesOrderAction, session.uid);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return orderErrorResponse(err);
  }
}
