import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { canViewDepartmentDashboard, getDepartmentById } from "@/lib/org";
import { listProjects } from "@/lib/projects";
import DepartmentDashboardView from "@/components/departments/DepartmentDashboardView";

export default async function DepartmentDashboardPage({ params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) redirect("/login");

  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) notFound();

  const department = await getDepartmentById(id);
  if (!department) notFound();

  const isAdmin = isAdminLevel(session.role);
  if (!isAdmin && !(await canViewDepartmentDashboard(session.uid, id))) redirect("/");

  const projects = await listProjects(id);

  return <DepartmentDashboardView department={department} projects={projects} isAdmin={isAdmin} />;
}
