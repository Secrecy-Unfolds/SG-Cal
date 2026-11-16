import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { canAccessModule } from "@/lib/orgModules";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { createSalesOrder, listSalesOrdersPage } from "@/lib/sales";
import { orderErrorResponse, parseOrderBody } from "@/app/api/sales/_shared";
import { withSaveKey } from "@/lib/saveKeyServer";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role) && !(await canAccessModule(session, "sales"))) {
    return NextResponse.json({ error: "Only Admins and Super Admins can view this" }, { status: 403 });
  }
  const { searchParams } = new URL(req.url);
  const page = Number(searchParams.get("page")) || 1;
  const pageSize = Number(searchParams.get("pageSize")) || DEFAULT_PAGE_SIZE;
  const { rows, total } = await listSalesOrdersPage(page, pageSize);
  return NextResponse.json({ orders: rows, total });
}

// Writes stay Admin-level, the same rule as every module (lib/orgModules.ts).
// withSaveKey: a retry from the same form after a lost reply gets the first
// reply back instead of creating a second record (lib/saveKeyServer.ts).
export const POST = withSaveKey("sales-order", async (req: NextRequest) => {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role)) {
    return NextResponse.json({ error: "Only Admins and Super Admins can create sales orders" }, { status: 403 });
  }
  const parsed = parseOrderBody(await req.json().catch(() => null));
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  if (parsed.items.length === 0) return NextResponse.json({ error: "Add at least one line" }, { status: 400 });
  try {
    const id = await createSalesOrder(parsed, session.uid);
    return NextResponse.json({ id }, { status: 201 });
  } catch (err) {
    return orderErrorResponse(err);
  }
});
