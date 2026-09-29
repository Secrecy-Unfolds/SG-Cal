import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { canViewDepartmentDashboard } from "@/lib/org";
import { listProjects, listTeams } from "@/lib/projects";

export const runtime = "nodejs";

function parseId(idParam: string): number | null {
  const id = Number(idParam);
  return Number.isInteger(id) && id > 0 ? id : null;
}

// Feeds AppShell's Department-scoped sidebar Projects/Teams sub-tree. Same
// access rule as the /departments/[id] dashboard page — Admin sees any
// Department, a plain user only their own.
export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const departmentId = parseId(params.id);
  if (!departmentId) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  const isAdmin = isAdminLevel(session.role);
  if (!isAdmin && !(await canViewDepartmentDashboard(session.uid, departmentId))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const projects = await listProjects(departmentId);
  const projectsWithTeams = await Promise.all(
    projects.map(async (project) => ({
      ...project,
      teams: await listTeams(project.id),
    }))
  );

  return NextResponse.json({ projects: projectsWithTeams });
}
