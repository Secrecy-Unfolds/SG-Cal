import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { canViewDepartmentDashboard } from "@/lib/org";
import { getProjectDetail } from "@/lib/projects";
import ProjectDashboardView from "@/components/departments/ProjectDashboardView";

export default async function ProjectDashboardPage({
  params,
}: {
  params: { id: string; projectId: string };
}) {
  const session = await getSession();
  if (!session) redirect("/login");

  const departmentId = Number(params.id);
  const projectId = Number(params.projectId);
  if (!Number.isInteger(departmentId) || departmentId <= 0) notFound();
  if (!Number.isInteger(projectId) || projectId <= 0) notFound();

  const project = await getProjectDetail(projectId);
  if (!project) notFound();
  if (project.department_id !== departmentId) notFound();

  const isAdmin = isAdminLevel(session.role);
  if (!isAdmin && !(await canViewDepartmentDashboard(session.uid, project.department_id))) redirect("/");

  return <ProjectDashboardView project={project} isAdmin={isAdmin} />;
}
