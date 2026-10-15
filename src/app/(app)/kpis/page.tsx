import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { isAdminLevel, listUsers } from "@/lib/users";
import { loadOrgSnapshot } from "@/lib/orgHierarchy";
import { getDirectReportIds, hasManagerialRole, listKpiPeriods } from "@/lib/kpi";
import KpiPageClient from "@/components/kpi/KpiPageClient";

// KPI system, Phase 1. Visible to Admin-level (every period and every
// employee) and to anyone with at least one direct report (their own
// reports only) — see src/lib/kpi.ts's hasManagerialRole / getDirectReportIds.
export default async function KpiPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  const isAdmin = isAdminLevel(session.role);

  let employees: { id: number; username: string }[];
  if (isAdmin) {
    employees = (await listUsers()).map((u) => ({ id: u.id, username: u.username }));
  } else {
    if (!(await hasManagerialRole(session.uid))) redirect("/");
    const [snapshot, allUsers] = await Promise.all([loadOrgSnapshot(), listUsers()]);
    const reportIds = new Set(getDirectReportIds(snapshot, session.uid));
    employees = allUsers.filter((u) => reportIds.has(u.id)).map((u) => ({ id: u.id, username: u.username }));
  }

  const [periods, disciplinePeriods] = await Promise.all([listKpiPeriods("goals"), listKpiPeriods("discipline")]);

  return (
    <KpiPageClient
      periods={periods}
      disciplinePeriods={disciplinePeriods}
      employees={employees}
      isAdmin={isAdmin}
      isSuperAdmin={session.role === "super_admin"}
    />
  );
}
