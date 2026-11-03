import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { listDepartments } from "@/lib/org";
import { listProjects } from "@/lib/projects";
import { getDepartmentPanels } from "@/lib/departmentDashboards";
import { directorLabel } from "@/lib/orgDisplay";
import { loadOrgSnapshot } from "@/lib/orgHierarchy";
import { canViewDashboard, dashboardViewer } from "@/lib/dashboardAccess";
import NotAvailable from "@/components/hud/NotAvailable";
import DirectorDashboardView from "@/components/departments/DirectorDashboardView";

// The dashboard for one Director position in the hierarchy: the departments
// that sit under it. Who may open it: lib/dashboardAccess.ts (the person who
// directs one of these departments, their Chief Officer, the CEO, the Super
// Admin).
export default async function DirectorDashboardPage({ params }: { params: { position: string } }) {
  const session = await getSession();
  if (!session) redirect("/login");

  const position = decodeURIComponent(params.position);
  const departments = (await listDepartments()).filter((d) => d.director_position === position);
  if (departments.length === 0) notFound();

  const allowed = canViewDashboard(await loadOrgSnapshot(), dashboardViewer(session), {
    kind: "director",
    departmentIds: departments.map((d) => d.id),
  });
  if (!allowed) return <NotAvailable />;

  const departmentIds = new Set(departments.map((d) => d.id));
  const projects = (await listProjects()).filter((p) => departmentIds.has(p.department_id));
  const panels = await getDepartmentPanels(departments, projects);

  return (
    <DirectorDashboardView
      position={position}
      label={directorLabel(position)}
      departments={departments}
      panels={panels}
    />
  );
}
