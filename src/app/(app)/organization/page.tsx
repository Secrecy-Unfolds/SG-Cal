import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { isAdminLevel, listUsersBasic } from "@/lib/users";
import { listDepartmentsPage, listJobTitles } from "@/lib/org";
import { listFacilities } from "@/lib/facilities";
import { buildOrgChart, loadOrgSnapshot } from "@/lib/orgHierarchy";
import { listProjects, listTeams } from "@/lib/projects";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import OrganizationTabs from "@/components/organization/OrganizationTabs";
import { canViewDashboard, dashboardViewer } from "@/lib/dashboardAccess";
import { CHIEF_OFFICERS } from "@/lib/orgDisplay";

export default async function OrganizationPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!isAdminLevel(session.role)) redirect("/");

  // `departments` only ever flows into DepartmentsClient's admin table here
  // (OrganizationTabs doesn't thread it anywhere else) — safe to fetch just
  // the first page directly, unlike layout.tsx's switcher / the project
  // forms, which need listDepartments()'s complete, unchanged list.
  const [departmentsPage, titles, facilities, users, snapshot, teams, projects] = await Promise.all([
    listDepartmentsPage(1, DEFAULT_PAGE_SIZE),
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
    />
  );
}
