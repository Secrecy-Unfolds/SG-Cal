import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { hasManagerialRole, createKpiPeriod, isKpiPeriodKind, listKpiPeriods } from "@/lib/kpi";
import { withSaveKey } from "@/lib/saveKeyServer";

export const runtime = "nodejs";

// Visible to Admin-level and to anyone who manages at least one direct
// report (Department Manager, Project Head, or Team Lead) — the same
// eligibility check that gates the /kpis page itself. `?kind=discipline`
// (Employee Productivity & Discipline KPIs, Phase 1) returns that kind's
// periods instead of Goals' — same route/shape, just filtered differently;
// an invalid/missing kind falls back to "goals" (unchanged behavior).
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role) && !(await hasManagerialRole(session.uid))) {
    return NextResponse.json({ error: "Not available" }, { status: 403 });
  }
  const kindParam = req.nextUrl.searchParams.get("kind");
  const kind = isKpiPeriodKind(kindParam) ? kindParam : "goals";
  return NextResponse.json({ periods: await listKpiPeriods(kind) });
}

// Opening a review period is Admin-level, same as every other "set up a
// structure other people then work inside" action in this app.
// withSaveKey (0.4.83): a retry from the same form after a lost reply gets the
// first reply back instead of creating a second record (lib/saveKeyServer.ts).
export const POST = withSaveKey("kpi-period", async (req: NextRequest) => {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role)) {
    return NextResponse.json({ error: "Only Admins and Super Admins can open a KPI period" }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const startDate = typeof body?.startDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.startDate) ? body.startDate : "";
  const endDate = typeof body?.endDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.endDate) ? body.endDate : "";
  const kind = isKpiPeriodKind(body?.kind) ? body.kind : "goals";
  if (!name) return NextResponse.json({ error: "Name is required" }, { status: 400 });
  if (!startDate || !endDate) return NextResponse.json({ error: "Start and end dates are required" }, { status: 400 });
  if (endDate < startDate) return NextResponse.json({ error: "End date can't be before the start date" }, { status: 400 });

  try {
    const period = await createKpiPeriod({ name, startDate, endDate, kind }, session.uid);
    return NextResponse.json({ period }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error && /unique/i.test(err.message) ? "A period with that name already exists" : "Something went wrong";
    return NextResponse.json({ error: message }, { status: 400 });
  }
});
