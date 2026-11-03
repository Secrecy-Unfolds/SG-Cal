import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { getDepartmentById } from "@/lib/org";
import { loadOrgSnapshot } from "@/lib/orgHierarchy";
import { canViewDashboard, dashboardViewer } from "@/lib/dashboardAccess";
import NotAvailable from "@/components/hud/NotAvailable";
import { listProjects } from "@/lib/projects";
import { canAccessModule } from "@/lib/orgModules";
import { getDepartmentPanels } from "@/lib/departmentDashboards";
import DepartmentDashboardView from "@/components/departments/DepartmentDashboardView";
import DepartmentPanels from "@/components/departments/DepartmentPanels";

export default async function DepartmentDashboardPage({ params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) redirect("/login");

  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) notFound();

  const department = await getDepartmentById(id);
  if (!department) notFound();

  // Who may open it: lib/dashboardAccess.ts. `isAdmin` below only decides
  // the module figures and edit controls once they're in.
  const allowed = canViewDashboard(await loadOrgSnapshot(), dashboardViewer(session), {
    kind: "department",
    departmentId: id,
  });
  if (!allowed) return <NotAvailable />;
  const isAdmin = isAdminLevel(session.role);

  const projects = await listProjects(id);

  // A plain user gets a module's figures only if they can open that module.
  const visibleModules = isAdmin
    ? department.module_keys
    : await Promise.all(department.module_keys.map(async (k) => ((await canAccessModule(session, k)) ? k : null))).then(
        (ks) => ks.filter((k): k is (typeof department.module_keys)[number] => k !== null)
      );
  const panels = await getDepartmentPanels([{ ...department, module_keys: visibleModules }], projects);

  return (
    <div>
      <DepartmentDashboardView department={department} projects={projects} isAdmin={isAdmin} />
      <DepartmentPanels panels={panels} />
    </div>
  );
}
