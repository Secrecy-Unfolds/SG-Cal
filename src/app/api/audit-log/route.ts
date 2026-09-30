import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { isAuditEntityType, listAuditLogPage } from "@/lib/auditLog";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role)) {
    return NextResponse.json({ error: "Only Admins and Super Admins can view this" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const entityTypeParam = searchParams.get("entityType");
  const entityType = isAuditEntityType(entityTypeParam) ? entityTypeParam : undefined;
  const from = searchParams.get("from") ?? undefined;
  const to = searchParams.get("to") ?? undefined;
  const page = Number(searchParams.get("page")) || 1;
  const pageSize = Number(searchParams.get("pageSize")) || DEFAULT_PAGE_SIZE;

  const { rows, total } = await listAuditLogPage({ entityType, from, to }, page, pageSize);
  return NextResponse.json({ entries: rows, total });
}
