import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getEmailsByIds, isAdminLevel } from "@/lib/users";
import { loadOrgSnapshot } from "@/lib/orgHierarchy";
import { createKpi, getDirectReportIds, getKpiPeriodById, isDirectReportOf, listKpisForPeriod } from "@/lib/kpi";
import { sendMailInBackground } from "@/lib/mailer";
import { kpiGoalSetEmail } from "@/lib/kpiEmailTemplates";
import { goneMessage } from "@/lib/notFound";
import { withSaveKey } from "@/lib/saveKeyServer";

export const runtime = "nodejs";

// A plain manager only ever sees their own direct reports' goals; Admin-level
// sees everyone's, optionally narrowed to one employee via ?employeeId=.
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const periodId = Number(searchParams.get("periodId"));
  if (!Number.isInteger(periodId) || periodId <= 0) return NextResponse.json({ error: "Invalid periodId" }, { status: 400 });
  const employeeIdParam = searchParams.get("employeeId");
  const employeeId = employeeIdParam !== null ? Number(employeeIdParam) : null;

  const admin = isAdminLevel(session.role);
  if (admin) {
    const kpis = await listKpisForPeriod(periodId, employeeId !== null ? [employeeId] : undefined);
    return NextResponse.json({ kpis });
  }

  const snapshot = await loadOrgSnapshot();
  if (employeeId !== null) {
    if (!isDirectReportOf(snapshot, session.uid, employeeId)) {
      return NextResponse.json({ error: "Not your direct report" }, { status: 403 });
    }
    return NextResponse.json({ kpis: await listKpisForPeriod(periodId, [employeeId]) });
  }
  const reports = getDirectReportIds(snapshot, session.uid);
  return NextResponse.json({ kpis: await listKpisForPeriod(periodId, reports) });
}

// Setting a goal: Admin-level for anyone, or a manager for their own direct
// report only, and only while the period is still open.
// withSaveKey (0.4.83): a retry from the same form after a lost reply gets the
// first reply back instead of creating a second record (lib/saveKeyServer.ts).
export const POST = withSaveKey("kpi", async (req: NextRequest) => {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => null);
  const periodId = Number(body?.periodId);
  const employeeId = Number(body?.employeeId);
  const title = typeof body?.title === "string" ? body.title.trim() : "";
  const description = typeof body?.description === "string" ? body.description.trim() : "";
  const target = typeof body?.target === "string" ? body.target.trim() : "";
  const weight = body?.weight === null || body?.weight === undefined || body?.weight === "" ? null : Number(body.weight);

  if (!Number.isInteger(periodId) || periodId <= 0) return NextResponse.json({ error: "Invalid periodId" }, { status: 400 });
  if (!Number.isInteger(employeeId) || employeeId <= 0) return NextResponse.json({ error: "Invalid employeeId" }, { status: 400 });
  if (!title) return NextResponse.json({ error: "Title is required" }, { status: 400 });
  if (weight !== null && (!Number.isFinite(weight) || weight < 0)) {
    return NextResponse.json({ error: "Weight must be zero or more" }, { status: 400 });
  }

  const period = await getKpiPeriodById(periodId);
  if (!period) return NextResponse.json({ error: goneMessage("KPI period") }, { status: 404 });
  if (period.status !== "open") return NextResponse.json({ error: "This period is closed" }, { status: 409 });

  const admin = isAdminLevel(session.role);
  if (!admin) {
    const snapshot = await loadOrgSnapshot();
    if (!isDirectReportOf(snapshot, session.uid, employeeId)) {
      return NextResponse.json({ error: "You can only set goals for your own direct reports" }, { status: 403 });
    }
  }

  const kpi = await createKpi({ periodId, employeeId, title, description, target, weight, setBy: session.uid });

  const recipients = await getEmailsByIds([employeeId]);
  const { subject, html } = kpiGoalSetEmail(kpi, period.name, session.username);
  sendMailInBackground({ to: recipients, subject, html });

  return NextResponse.json({ kpi }, { status: 201 });
});
