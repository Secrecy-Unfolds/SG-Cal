import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { listDepartments } from "@/lib/org";
import { listProjects } from "@/lib/projects";
import { getDepartmentPanels } from "@/lib/departmentDashboards";
import { getEmployeeDetails } from "@/lib/hr";
import { chiefOfficerBySlug } from "@/lib/orgDisplay";
import ChiefOfficerDashboardView from "@/components/departments/ChiefOfficerDashboardView";

// The dashboard for one chief officer: every Department that reports up to
// them, grouped under their Director positions. Admin-level, or the
// specific person who holds this Chief Officer position (resolved via
// employee_details' job_title_key + position — same "a person, not just a
// department-level text tag" link `/directors/[position]` already uses via
// director_id). Previously Admin-level only, "since the chief officers
// aren't stored as people on these Departments yet" — now they are, so this
// matches the Director dashboard's own `isAdmin || directsOne` pattern
// (needed so `/`'s new CEO/Chief-Officer auto-redirect doesn't loop back
// here only to bounce straight out again for a non-admin Chief Officer).
export default async function ChiefOfficerDashboardPage({ params }: { params: { slug: string } }) {
  const session = await getSession();
  if (!session) redirect("/login");

  const chief = chiefOfficerBySlug(params.slug);
  if (!chief) notFound();

  const isAdmin = isAdminLevel(session.role);
  const myDetails = await getEmployeeDetails(session.uid);
  const isThisChiefOfficer = myDetails?.job_title_key === "chief_officer" && myDetails.position === chief.value;
  if (!isAdmin && !isThisChiefOfficer) redirect("/");

  const departments = (await listDepartments()).filter((d) => d.chief_officer === chief.value);
  const departmentIds = new Set(departments.map((d) => d.id));
  const projects = (await listProjects()).filter((p) => departmentIds.has(p.department_id));
  // getDepartmentPanels([], ...) means "no department filter" to the panel
  // queries themselves (company-wide) — correct for a genuine unfiltered
  // view, but wrong here: zero Departments assigned to this Chief Officer
  // (a real early-stage-business state, not an error) must show empty
  // panels, never the whole company's figures.
  const panels = departments.length > 0 ? await getDepartmentPanels(departments, projects) : [];
  return <ChiefOfficerDashboardView title={chief.title} departments={departments} panels={panels} />;
}
