import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { getKpiPeriodById, setKpiPeriodStatus } from "@/lib/kpi";

export const runtime = "nodejs";

// Closing a period is Admin-level; reopening a closed one is Super-Admin-only
// — same asymmetry as Accounting's closed periods (docs/erp-v5-roadmap.md).
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  const body = (await req.json().catch(() => null)) as { status?: unknown } | null;
  const status = body?.status;
  if (status !== "open" && status !== "closed") {
    return NextResponse.json({ error: "status must be \"open\" or \"closed\"" }, { status: 400 });
  }

  const period = await getKpiPeriodById(id);
  if (!period) return NextResponse.json({ error: "Not found" }, { status: 404 });

  if (status === "closed") {
    if (!isAdminLevel(session.role)) {
      return NextResponse.json({ error: "Only Admins and Super Admins can close a KPI period" }, { status: 403 });
    }
  } else {
    if (session.role !== "super_admin") {
      return NextResponse.json({ error: "Only a Super Admin can reopen a closed KPI period" }, { status: 403 });
    }
  }

  await setKpiPeriodStatus(id, status);
  return NextResponse.json({ ok: true });
}
