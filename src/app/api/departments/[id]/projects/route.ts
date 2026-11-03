import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { listProjects, listTeams } from "@/lib/projects";
import { loadOrgSnapshot } from "@/lib/orgHierarchy";
import { canViewDashboard, dashboardViewer } from "@/lib/dashboardAccess";

export const runtime = "nodejs";

function parseId(idParam: string): number | null {
  const id = Number(idParam);
  return Number.isInteger(id) && id > 0 ? id : null;
}

// Feeds AppShell's Department-scoped sidebar: whether its Dashboard link
// shows, and the Projects/Teams sub-tree. Only what this person may open
// (lib/dashboardAccess.ts) — a Project appears if they can open it or one of
// its Teams (`canOpen` says which), and only their openable Teams are listed.
export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const departmentId = parseId(params.id);
  if (!departmentId) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  const [snapshot, projects] = await Promise.all([loadOrgSnapshot(), listProjects(departmentId)]);
  const viewer = dashboardViewer(session);
  const can = (target: Parameters<typeof canViewDashboard>[2]) => canViewDashboard(snapshot, viewer, target);

  const projectsWithTeams = await Promise.all(
    projects.map(async (project) => ({
      ...project,
      canOpen: can({ kind: "project", projectId: project.id }),
      teams: (await listTeams(project.id)).filter((t) => can({ kind: "team", teamId: t.id })),
    }))
  );

  return NextResponse.json({
    canOpenDepartment: can({ kind: "department", departmentId }),
    projects: projectsWithTeams.filter((p) => p.canOpen || p.teams.length > 0),
  });
}
