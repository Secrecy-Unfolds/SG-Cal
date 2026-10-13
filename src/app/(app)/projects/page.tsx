import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { isAdminLevel, listUsersBasic } from "@/lib/users";
import { listDepartments, listDepartmentsForUser } from "@/lib/org";
import { listProjectsPage } from "@/lib/projects";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import ProjectsListClient from "@/components/projects/ProjectsListClient";

export default async function ProjectsPage() {
  const session = await getSession();
  if (!session) redirect("/login");

  const isAdmin = isAdminLevel(session.role);
  // Navigation redesign (2026-10-12, user's explicit request): Admin-level,
  // as before, plus now also a non-admin person with more than one
  // Department (a Director over several) — same `hasChoice` condition
  // AppShell.tsx's Department switcher already uses. View-only for that
  // second group, AND scoped to only their own Departments' projects
  // (revised same day after a flagged concern — not the whole company).
  // ProjectsListClient hides create; ProjectDetailClient/TeamsManager hide
  // edit/delete/team-management, via the `isAdmin` prop threaded below.
  const departments = isAdmin ? await listDepartments() : await listDepartmentsForUser(session.uid);
  if (!isAdmin && departments.length <= 1) redirect("/");

  const [projectsPage, users] = await Promise.all([
    listProjectsPage(undefined, 1, DEFAULT_PAGE_SIZE, isAdmin ? undefined : departments.map((d) => d.id)),
    listUsersBasic(),
  ]);
  return <ProjectsListClient initial={projectsPage} departments={departments} users={users} isAdmin={isAdmin} />;
}
