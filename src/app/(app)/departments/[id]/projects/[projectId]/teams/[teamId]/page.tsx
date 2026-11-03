import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { loadOrgSnapshot } from "@/lib/orgHierarchy";
import { canViewDashboard, dashboardViewer } from "@/lib/dashboardAccess";
import NotAvailable from "@/components/hud/NotAvailable";
import { getProjectById, getTeamById } from "@/lib/projects";
import TeamDashboardView from "@/components/departments/TeamDashboardView";

export default async function TeamDashboardPage({
  params,
}: {
  params: { id: string; projectId: string; teamId: string };
}) {
  const session = await getSession();
  if (!session) redirect("/login");

  const departmentId = Number(params.id);
  const projectId = Number(params.projectId);
  const teamId = Number(params.teamId);
  if (!Number.isInteger(departmentId) || departmentId <= 0) notFound();
  if (!Number.isInteger(projectId) || projectId <= 0) notFound();
  if (!Number.isInteger(teamId) || teamId <= 0) notFound();

  const team = await getTeamById(teamId);
  if (!team) notFound();
  if (team.project_id !== projectId) notFound();

  const project = await getProjectById(team.project_id);
  if (!project) notFound();
  if (project.department_id !== departmentId) notFound();

  const snapshot = await loadOrgSnapshot();
  const viewer = dashboardViewer(session);
  if (!canViewDashboard(snapshot, viewer, { kind: "team", teamId })) return <NotAvailable />;

  return (
    <TeamDashboardView
      team={team}
      project={project}
      canOpenProject={canViewDashboard(snapshot, viewer, { kind: "project", projectId })}
    />
  );
}
