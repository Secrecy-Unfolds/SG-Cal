import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { isAdminLevel, listUsersBasic } from "@/lib/users";
import { listDepartments } from "@/lib/org";
import { listProjectsPage } from "@/lib/projects";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import ProjectsListClient from "@/components/projects/ProjectsListClient";

export default async function ProjectsPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  // Admin-level only for now — Project Heads / members get their own view with
  // the visibility phase (docs/org-structure-plan.md, Phase 4).
  if (!isAdminLevel(session.role)) redirect("/");

  const [projectsPage, departments, users] = await Promise.all([
    listProjectsPage(undefined, 1, DEFAULT_PAGE_SIZE),
    listDepartments(),
    listUsersBasic(),
  ]);
  return <ProjectsListClient initial={projectsPage} departments={departments} users={users} />;
}
