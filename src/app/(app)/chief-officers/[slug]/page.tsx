import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { listDepartments } from "@/lib/org";
import { chiefOfficerBySlug } from "@/lib/orgDisplay";
import ChiefOfficerDashboardView from "@/components/departments/ChiefOfficerDashboardView";

// The dashboard for one chief officer: every Department that reports up to
// them, grouped under their Director positions. Admin-level only for now, the
// same as the Director dashboard, since the chief officers aren't stored as
// people on these Departments yet.
export default async function ChiefOfficerDashboardPage({ params }: { params: { slug: string } }) {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!isAdminLevel(session.role)) redirect("/");

  const chief = chiefOfficerBySlug(params.slug);
  if (!chief) notFound();

  const departments = (await listDepartments()).filter((d) => d.chief_officer === chief.value);
  return <ChiefOfficerDashboardView title={chief.title} departments={departments} />;
}
