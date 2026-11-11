import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getEmailsByIds, isAdminLevel } from "@/lib/users";
import { getKpiPeriodById, setKpiPeriodStatus } from "@/lib/kpi";
import { getDisciplineScoreSummary, getDisciplineScoredEmployeeIds } from "@/lib/disciplineKpi";
import { sendMailInBackground } from "@/lib/mailer";
import { disciplineReviewClosedEmail } from "@/lib/disciplineKpiEmailTemplates";
import { goneMessage } from "@/lib/notFound";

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
  if (!period) return NextResponse.json({ error: goneMessage("KPI period") }, { status: 404 });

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

  // Discipline's batched close-out email (see disciplineKpi.ts's
  // getDisciplineScoredEmployeeIds comment) — only on a real open→closed
  // transition, not a redundant close on an already-closed period, and
  // only for Discipline periods (Goals emails per-action instead, at
  // set/score time, unchanged).
  if (status === "closed" && period.status !== "closed" && period.kind === "discipline") {
    const employeeIds = await getDisciplineScoredEmployeeIds(id);
    for (const employeeId of employeeIds) {
      const [scores, recipients] = await Promise.all([
        getDisciplineScoreSummary(id, employeeId),
        getEmailsByIds([employeeId]),
      ]);
      if (scores.length === 0 || recipients.length === 0) continue;
      const { subject, html } = disciplineReviewClosedEmail(period.name, scores);
      sendMailInBackground({ to: recipients, subject, html });
    }
  }

  return NextResponse.json({ ok: true });
}
