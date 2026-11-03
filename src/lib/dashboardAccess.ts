import type { OrgSnapshot } from "@/lib/orgHierarchy";

// Who may open which dashboard (docs/erp-v5-roadmap.md, "hierarchy-based
// visibility"; the user: "make sure that employees cannot see dashboard of
// someone above their herarchy; Only CEO and Super Admin can see and access
// everything"). Pure — decided from the org snapshot alone — so it's
// unit-tested directly, and every dashboard page and the sidebar ask this
// one function rather than each keeping its own check.
//
// - Super Admin (role) or the CEO (job title): every dashboard.
// - Everyone else: their own level and below, in their own branch only —
//   never a level above, never a sibling's:
//     Chief Officer -> their own, plus the Directors / Departments that
//       report up to their position, and those Departments' Projects/Teams
//     Director -> the Director dashboards and Departments they direct (+
//       Projects/Teams)
//     Manager -> their Department (+ its Projects/Teams)
//     Project Head -> the Projects they head (+ their Teams)
//     Team Lead -> their Team
//     a Team member -> their Team; a Project member with no Team -> their
//       Project; anyone else -> none (the Department dashboard is the
//       Manager's level).
// - The `admin` role on its own grants no dashboard: this is dashboards only
//   — module access is decided elsewhere and unchanged.

export type DashboardViewer = { id: number; isSuperAdmin: boolean };

export function dashboardViewer(session: { uid: number; role: string }): DashboardViewer {
  return { id: session.uid, isSuperAdmin: session.role === "super_admin" };
}

export type DashboardTarget =
  | { kind: "ceo" }
  // One of the CHIEF_OFFICERS titles.
  | { kind: "chief_officer"; position: string }
  // A Director dashboard is per Director position; these are the
  // Departments under it.
  | { kind: "director"; departmentIds: number[] }
  | { kind: "department"; departmentId: number }
  | { kind: "project"; projectId: number }
  | { kind: "team"; teamId: number };

export function canViewDashboard(s: OrgSnapshot, viewer: DashboardViewer, target: DashboardTarget): boolean {
  const me = s.people.get(viewer.id);
  if (viewer.isSuperAdmin || me?.titleKey === "ceo") return true;
  if (!me) return false;

  const myPosition = me.titleKey === "chief_officer" ? me.position : null;
  const underMyPosition = (departmentId: number) =>
    myPosition !== null && s.departments.get(departmentId)?.chiefOfficer === myPosition;
  const directs = (departmentId: number) => s.departments.get(departmentId)?.directorId === viewer.id;
  const canDepartment = (departmentId: number) =>
    underMyPosition(departmentId) || directs(departmentId) || s.departments.get(departmentId)?.managerId === viewer.id;
  const canProject = (projectId: number) => {
    const project = s.projects.get(projectId);
    if (!project) return false;
    return canDepartment(project.departmentId) || project.headId === viewer.id || s.projectOfDirect.get(viewer.id) === projectId;
  };
  const canTeam = (teamId: number) => {
    const team = s.teams.get(teamId);
    if (!team) return false;
    const project = s.projects.get(team.projectId);
    if (project && (canDepartment(project.departmentId) || project.headId === viewer.id)) return true;
    return team.leadId === viewer.id || s.teamOfMember.get(viewer.id) === teamId;
  };

  switch (target.kind) {
    case "ceo":
      return false;
    case "chief_officer":
      return myPosition !== null && myPosition === target.position;
    case "director":
      // Their own Director dashboard, or one entirely under their Chief
      // Officer position.
      return (
        target.departmentIds.length > 0 &&
        (target.departmentIds.some(directs) || target.departmentIds.every(underMyPosition))
      );
    case "department":
      return canDepartment(target.departmentId);
    case "project":
      return canProject(target.projectId);
    case "team":
      return canTeam(target.teamId);
  }
}
