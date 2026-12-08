import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import ApprovalsBanner from "@/components/approvals/ApprovalsBanner";
import { listDepartments } from "@/lib/org";
import { listProjects } from "@/lib/projects";
import { getDepartmentPanels } from "@/lib/departmentDashboards";
import { loadOrgSnapshot } from "@/lib/orgHierarchy";
import { canViewDashboard, dashboardViewer } from "@/lib/dashboardAccess";
import NotAvailable from "@/components/hud/NotAvailable";
import { chiefOfficerBySlug } from "@/lib/orgDisplay";
import ChiefOfficerDashboardView from "@/components/departments/ChiefOfficerDashboardView";

// The dashboard for one chief officer: every Department that reports up to
// them, grouped under their Director positions. The person who holds this
// Chief Officer position, the CEO, or the Super Admin (lib/dashboardAccess.ts);
// anyone else gets the "Not available" page.
export default async function ChiefOfficerDashboardPage({ params }: { params: { slug: string } }) {
  const session = await getSession();
  if (!session) redirect("/login");

  const chief = chiefOfficerBySlug(params.slug);
  if (!chief) notFound();

  const allowed = canViewDashboard(await loadOrgSnapshot(), dashboardViewer(session), {
    kind: "chief_officer",
    position: chief.title,
  });
  if (!allowed) return <NotAvailable />;

  const departments = (await listDepartments()).filter((d) => d.chief_officer === chief.title);
  const departmentIds = new Set(departments.map((d) => d.id));
  const projects = (await listProjects()).filter((p) => departmentIds.has(p.department_id));
  // getDepartmentPanels([], ...) means "no department filter" to the panel
  // queries themselves (company-wide) — correct for a genuine unfiltered
  // view, but wrong here: zero Departments assigned to this Chief Officer
  // (a real early-stage-business state, not an error) must show empty
  // panels, never the whole company's figures.
  const panels = departments.length > 0 ? await getDepartmentPanels(departments, projects) : [];
  // 0.5.88 (F6): a Chief Officer lands here, not the home page.
  return (
    <>
      <ApprovalsBanner session={session} />
      <ChiefOfficerDashboardView title={chief.title} departments={departments} panels={panels} />
    </>
  );
}
