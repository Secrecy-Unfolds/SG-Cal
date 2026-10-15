import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { listDepartments } from "@/lib/org";
import { listProjects } from "@/lib/projects";
import { getDepartmentPanels } from "@/lib/departmentDashboards";
import { directorLabel } from "@/lib/orgDisplay";
import DirectorDashboardView from "@/components/departments/DirectorDashboardView";

// The dashboard for one Director position in the hierarchy: the departments
// that sit under it. A Director isn't stored on a department's manager row
// here, so the view is Admin-level or a person who directs one of these
// departments (departments.director_id).
export default async function DirectorDashboardPage({ params }: { params: { position: string } }) {
  const session = await getSession();
  if (!session) redirect("/login");

  const position = decodeURIComponent(params.position);
  const departments = (await listDepartments()).filter((d) => d.director_position === position);
  if (departments.length === 0) notFound();

  const isAdmin = isAdminLevel(session.role);
  const directsOne = departments.some((d) => d.director_id === session.uid);
  if (!isAdmin && !directsOne) redirect("/");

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
