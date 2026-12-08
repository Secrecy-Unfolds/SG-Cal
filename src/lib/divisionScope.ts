import type { OrgSnapshot } from "@/lib/orgHierarchy";
import { canViewDashboard, type DashboardViewer } from "@/lib/dashboardAccess";

// What part of a division (lib/orgDisplay.ts's DIVISIONS) one viewer may see
// on its page. Decided entirely by the dashboard rule (lib/dashboardAccess.ts,
// scoped 2026-11-17: "same rule as dashboards"), never a rule of its own:
//   - departmentIds: Departments whose dashboard opens for them (the CEO,
//     the Super Admin, the division's Chief Officer, a Director, a Manager).
//     Everything in these counts: every person, item and Project.
//   - projectIds: Projects whose dashboard opens for them, which covers
//     every Project in those Departments plus one they head or are a direct
//     member of.
//   - teamIds: likewise, Teams (every Team in a visible Department, or under
//     a Project they head, plus one they lead or are a member of).
// Pure, decided from the org snapshot alone, so it's unit-tested directly.
export type DivisionScope = {
  departmentIds: number[];
  projectIds: number[];
  teamIds: number[];
};

// `departmentIds` = every Department in the division (all of them, not only
// the ones this viewer can open).
export function divisionScope(s: OrgSnapshot, viewer: DashboardViewer, departmentIds: number[]): DivisionScope {
  const inDivision = new Set(departmentIds);
  const projectInDivision = (projectId: number) => {
    const project = s.projects.get(projectId);
    return project !== undefined && inDivision.has(project.departmentId);
  };
  return {
    departmentIds: departmentIds.filter((id) => canViewDashboard(s, viewer, { kind: "department", departmentId: id })),
    projectIds: [...s.projects.values()]
      .filter((p) => inDivision.has(p.departmentId) && canViewDashboard(s, viewer, { kind: "project", projectId: p.id }))
      .map((p) => p.id),
    teamIds: [...s.teams.values()]
      .filter((t) => projectInDivision(t.projectId) && canViewDashboard(s, viewer, { kind: "team", teamId: t.id }))
      .map((t) => t.id),
  };
}

// Nothing in the division is open to this viewer: no clickable sidebar entry,
// and the page answers "Not available".
export function isEmptyScope(scope: DivisionScope): boolean {
  return scope.departmentIds.length === 0 && scope.projectIds.length === 0 && scope.teamIds.length === 0;
}
