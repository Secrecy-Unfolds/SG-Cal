import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { isAdminLevel, listUsersBasic } from "@/lib/users";
import { listDepartments, listDepartmentsForUser } from "@/lib/org";
import { getProjectDetail } from "@/lib/projects";
import ProjectDetailClient from "@/components/projects/ProjectDetailClient";

export default async function ProjectDetailPage({ params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) redirect("/login");

  // Same access gate as the Projects list page: Admin-level, or a
  // non-admin person with more than one Department. View-only for the
  // latter — ProjectDetailClient hides Edit/Delete via the isAdmin prop.
  // AND (revised 2026-10-12, same day, after a flagged concern): this
  // specific project's own Department must be one of theirs — having
  // more than one Department only grants the list view, not every other
  // Department's individual projects too.
  const isAdmin = isAdminLevel(session.role);
  const departmentsForUser = isAdmin ? null : await listDepartmentsForUser(session.uid);
  if (!isAdmin && (departmentsForUser?.length ?? 0) <= 1) redirect("/");

  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) notFound();

  const [project, departments, users] = await Promise.all([
    getProjectDetail(id),
    isAdmin ? listDepartments() : Promise.resolve(departmentsForUser ?? []),
    listUsersBasic(),
  ]);
  if (!project) notFound();
  if (!isAdmin && !departmentsForUser!.some((d) => d.id === project.department_id)) redirect("/projects");

  return <ProjectDetailClient project={project} departments={departments} users={users} isAdmin={isAdmin} />;
}
