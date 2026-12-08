import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { isAdminLevel, listUsersBasic } from "@/lib/users";
import { listDepartments, listDepartmentsPage, listJobTitles } from "@/lib/org";
import { listFacilities } from "@/lib/facilities";
import { buildOrgChart, loadOrgSnapshot } from "@/lib/orgHierarchy";
import { listProjects, listTeams } from "@/lib/projects";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import OrganizationTabs from "@/components/organization/OrganizationTabs";
import { canViewDashboard, dashboardViewer } from "@/lib/dashboardAccess";
import { CHIEF_OFFICERS } from "@/lib/orgDisplay";
import { buildDashboardDirectory } from "@/lib/dashboardDirectory";

export default async function OrganizationPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!isAdminLevel(session.role)) redirect("/");

  // `departments` only ever flows into DepartmentsClient's admin table here
  // (OrganizationTabs doesn't thread it anywhere else) — safe to fetch just
  // the first page directly, unlike layout.tsx's switcher / the project
  // forms, which need listDepartments()'s complete, unchanged list.
  const [departmentsPage, allDepartments, titles, facilities, users, snapshot, teams, projects] = await Promise.all([
    listDepartmentsPage(1, DEFAULT_PAGE_SIZE),
    listDepartments(),
    listJobTitles(),
    listFacilities(),
    listUsersBasic(),
    loadOrgSnapshot(),
    listTeams(),
    listProjects(),
  ]);
  const { roots, unplaced } = buildOrgChart(snapshot);
  // The page is Admin-level, but the CEO / Chief Officer dashboards it links
  // to aren't (lib/dashboardAccess.ts) — only the ones this viewer may open.
  const viewer = dashboardViewer(session);
  const dashboardLinks = {
    ceo: canViewDashboard(snapshot, viewer, { kind: "ceo" }),
    chiefOfficerSlugs: CHIEF_OFFICERS.filter((c) =>
      canViewDashboard(snapshot, viewer, { kind: "chief_officer", position: c.title })
    ).map((c) => c.slug),
  };
  // The Dashboards tab (0.5.40): the sidebar's old Department picker, moved
  // here ("remove and select from org"). Only what this viewer may open.
  const directory = buildDashboardDirectory(snapshot, viewer, {
    departments: allDepartments,
    projects: projects.map((p) => ({ id: p.id, name: p.name, department_id: p.department_id })),
    teams: teams.map((t) => ({ id: t.id, name: t.name, project_id: t.project_id })),
  });

  return (
    <OrganizationTabs
      departmentsInitial={departmentsPage}
      titles={titles}
      facilities={facilities}
      users={users}
      teams={teams}
      projects={projects.map((p) => ({ id: p.id, name: p.name }))}
      roots={roots}
      unplaced={unplaced}
      dashboardLinks={dashboardLinks}
      directory={directory}
      isSuperAdmin={session.role === "super_admin"}
    />
  );
}
