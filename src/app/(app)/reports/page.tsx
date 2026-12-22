import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { REPORTS } from "@/lib/reports/registry";
import { createReportContext } from "@/lib/reports/context";
import type { ReportCatalogEntry, ReportOption, ReportOptionSource } from "@/lib/reports/types";
import { listDepartments } from "@/lib/org";
import { listFacilities } from "@/lib/facilities";
import { listCustomers } from "@/lib/customers";
import { listKpiPeriods } from "@/lib/kpi";
import { listProjectsWithTeams } from "@/lib/projects";
import { listGlAccounts } from "@/lib/gl/accounts";
import { costCenterValue } from "@/lib/gl/statementsDisplay";
import { employeeOptionLabel, listReportableEmployees } from "@/lib/reports/employeeProfileReport";
import ReportsClient from "@/components/reports/ReportsClient";

// The Reports page (docs/erp-v6-roadmap.md, "Reports: PDF and CSV exports"):
// every report this viewer may run (each report's canRun, the same rule as
// the page that holds that data), each downloadable as PDF or CSV.
// 0.5.119: ?report=<key> opens with that report chosen (the Pipeline's
// Export link), when this viewer may run it.
export default async function ReportsPage({ searchParams }: { searchParams: { report?: string } }) {
  const session = await getSession();
  if (!session) redirect("/login");

  const ctx = createReportContext(session);
  const allowed = await Promise.all(REPORTS.map(async (r) => ((await r.canRun(ctx)) ? r.catalog : null)));
  const reports = allowed.filter((c): c is ReportCatalogEntry => c !== null);

  // Only the option lists this viewer's reports actually use.
  const sources = new Set(
    reports.flatMap((r) => r.fields.flatMap((f) => (f.type === "source" ? [f.source] : [])))
  );
  const options: Partial<Record<ReportOptionSource, ReportOption[]>> = {};
  await Promise.all([
    sources.has("departments") &&
      listDepartments().then((rows) => {
        options.departments = rows.map((d) => ({ value: String(d.id), label: d.name }));
      }),
    sources.has("facilities") &&
      listFacilities().then((rows) => {
        options.facilities = rows.map((f) => ({ value: String(f.id), label: f.name }));
      }),
    sources.has("customers") &&
      listCustomers().then((rows) => {
        options.customers = rows.map((c) => ({ value: String(c.id), label: c.name }));
      }),
    sources.has("employees") &&
      listReportableEmployees(ctx).then((rows) => {
        options.employees = rows
          .map((r) => ({ value: String(r.employee.user_id), label: employeeOptionLabel(r.employee) }))
          .sort((a, b) => a.label.localeCompare(b.label));
      }),
    sources.has("kpiPeriods") &&
      Promise.all([listKpiPeriods("goals"), listKpiPeriods("discipline")]).then(([goals, discipline]) => {
        options.kpiPeriods = [...goals, ...discipline]
          .sort((a, b) => b.start_date.localeCompare(a.start_date))
          .map((p) => ({
            value: String(p.id),
            label: `${p.kind === "discipline" ? "Discipline" : "Goals"}: ${p.name} (${p.start_date} → ${p.end_date})`,
          }));
      }),
    // The journal statements' pickers (0.5.48): only Admin-level users run
    // those reports, so only they get these lists.
    sources.has("glAccounts") &&
      listGlAccounts().then((rows) => {
        options.glAccounts = rows
          .filter((a) => !a.is_group)
          .map((a) => ({ value: String(a.id), label: `${a.code} ${a.name}${a.is_active ? "" : " (inactive)"}` }));
      }),
    sources.has("costCenters") &&
      Promise.all([listDepartments(), listProjectsWithTeams()]).then(([departments, projects]) => {
        options.costCenters = [
          ...departments.map((d) => ({ value: costCenterValue({ kind: "department", id: d.id }), label: `Department: ${d.name}` })),
          ...projects.map((p) => ({ value: costCenterValue({ kind: "project", id: p.id }), label: `Project: ${p.name}` })),
          ...projects.flatMap((p) =>
            p.teams.map((t) => ({ value: costCenterValue({ kind: "team", id: t.id }), label: `Team: ${t.name} (${p.name})` }))
          ),
        ];
      }),
  ]);

  const initialKey = reports.some((r) => r.key === searchParams.report) ? searchParams.report! : null;
  return <ReportsClient reports={reports} options={options} initialKey={initialKey} />;
}
