import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { canManageEmployeeKpis, getKpiById, getKpiPeriodById, scoreKpi } from "@/lib/kpi";
import { getEmailsByIds } from "@/lib/users";
import { sendMailInBackground } from "@/lib/mailer";
import { kpiScoredEmail } from "@/lib/kpiEmailTemplates";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

// Phase 2's "mark" step. Scoring is allowed whether the KPI is pending or
// already scored (a manager can correct a mistake) — only a closed period
// blocks it, same gate as editing/deleting a goal.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  const existing = await getKpiById(id);
  if (!existing) return NextResponse.json({ error: goneMessage("KPI") }, { status: 404 });

  if (!(await canManageEmployeeKpis(session, existing.employee_id))) {
    return NextResponse.json({ error: "You can only score goals for your own direct reports" }, { status: 403 });
  }

  const period = await getKpiPeriodById(existing.period_id);
  if (!period || period.status !== "open") return NextResponse.json({ error: "This period is closed" }, { status: 409 });

  const body = await req.json().catch(() => null);
  const score = Number(body?.score);
  const comment = typeof body?.comment === "string" ? body.comment.trim() : "";
  if (!Number.isFinite(score) || score < 1 || score > 5) {
    return NextResponse.json({ error: "Score must be between 1 and 5" }, { status: 400 });
  }

  await scoreKpi(id, { score, comment, scoredBy: session.uid });

  const scored = await getKpiById(id);
  if (scored) {
    const recipients = await getEmailsByIds([scored.employee_id]);
    const { subject, html } = kpiScoredEmail(scored, period.name, session.username);
    sendMailInBackground({ to: recipients, subject, html });
  }

  return NextResponse.json({ ok: true });
}
