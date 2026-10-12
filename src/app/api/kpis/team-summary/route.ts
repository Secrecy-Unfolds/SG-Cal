import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isAdminLevel, listUsers } from "@/lib/users";
import { loadOrgSnapshot } from "@/lib/orgHierarchy";
import { getDirectReportIds, getTeamKpiSummary } from "@/lib/kpi";

export const runtime = "nodejs";

// Phase 4: the manager's "My Team" summary for one period. The employee set
// is computed live here (Admin-level: everyone; a plain manager: their own
// direct reports), the same scope GET /api/kpis already uses — never taken
// from the client.
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const periodId = Number(searchParams.get("periodId"));
  if (!Number.isInteger(periodId) || periodId <= 0) return NextResponse.json({ error: "Invalid periodId" }, { status: 400 });

  const employeeIds = isAdminLevel(session.role)
    ? (await listUsers()).map((u) => u.id)
    : getDirectReportIds(await loadOrgSnapshot(), session.uid);

  return NextResponse.json({ summary: await getTeamKpiSummary(periodId, employeeIds) });
}
