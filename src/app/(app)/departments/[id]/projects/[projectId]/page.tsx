import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { loadOrgSnapshot } from "@/lib/orgHierarchy";
import { canViewDashboard, dashboardViewer } from "@/lib/dashboardAccess";
import NotAvailable from "@/components/hud/NotAvailable";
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

  const snapshot = await loadOrgSnapshot();
  const viewer = dashboardViewer(session);
  if (!canViewDashboard(snapshot, viewer, { kind: "project", projectId })) return <NotAvailable />;
  const isAdmin = isAdminLevel(session.role);

  // Links out of this page only where they'd open (a Project member may not
  // see the Department above it, or Teams they aren't on).
  return (
    <ProjectDashboardView
      project={project}
      isAdmin={isAdmin}
      canOpenDepartment={canViewDashboard(snapshot, viewer, { kind: "department", departmentId })}
      openTeamIds={project.teams.filter((t) => canViewDashboard(snapshot, viewer, { kind: "team", teamId: t.id })).map((t) => t.id)}
    />
  );
}
