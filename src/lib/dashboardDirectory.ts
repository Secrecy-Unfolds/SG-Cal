import type { OrgSnapshot } from "@/lib/orgHierarchy";
import { canViewDashboard, type DashboardViewer } from "@/lib/dashboardAccess";
import { divisionScope, isEmptyScope } from "@/lib/divisionScope";
import { DIVISIONS, directorLabel, divisionForChiefOfficer, type DivisionSlug } from "@/lib/orgDisplay";

// Organization's "Dashboards" tab (0.5.40): every Division, Director,
// Department, Project and Team dashboard one viewer may open. It replaces
// the sidebar's Department picker (the user, 2026-11-26: "remove and select
// from org"). Same shape and rules the picker had:
//   - a division (Engineering, Software & AI) is one entry, not its
//     Departments, shown when its page has anything for this viewer
//     (lib/divisionScope.ts);
//   - every other Department sits under its Director position;
//   - a Department is listed when its own dashboard opens for them or a
//     Project / Team dashboard inside it does; a Director heading is a link
//     only when the Director dashboard itself opens.
// Who may open what is lib/dashboardAccess.ts, never a rule of its own here.
// Pure, decided from the snapshot plus names, so it's unit-tested directly.

export type DirectoryTeam = { id: number; name: string };
export type DirectoryProject = { id: number; name: string; canOpen: boolean; teams: DirectoryTeam[] };
export type DirectoryDepartment = { id: number; name: string; canOpen: boolean; projects: DirectoryProject[] };
export type DirectoryDirector = {
  position: string;
  label: string;
  canOpen: boolean;
  departments: DirectoryDepartment[];
};
export type DashboardDirectory = {
  divisions: { slug: DivisionSlug; label: string }[];
  directors: DirectoryDirector[];
  // Departments with no Director position.
  departments: DirectoryDepartment[];
};

export type DirectoryNames = {
  departments: { id: number; name: string; director_position: string | null; chief_officer: string | null }[];
  projects: { id: number; name: string; department_id: number }[];
  teams: { id: number; name: string; project_id: number }[];
};

export function buildDashboardDirectory(s: OrgSnapshot, viewer: DashboardViewer, names: DirectoryNames): DashboardDirectory {
  const can = (target: Parameters<typeof canViewDashboard>[2]) => canViewDashboard(s, viewer, target);

  const divisions = DIVISIONS.filter((division) => {
    const ids = [...s.departments.values()].filter((d) => d.chiefOfficer === division.chiefOfficer).map((d) => d.id);
    return !isEmptyScope(divisionScope(s, viewer, ids));
  }).map((division) => ({ slug: division.slug, label: division.label }));

  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

  const departmentEntry = (d: DirectoryNames["departments"][number]): DirectoryDepartment | null => {
    const projects: DirectoryProject[] = names.projects
      .filter((p) => p.department_id === d.id)
      .map((p) => ({
        id: p.id,
        name: p.name,
        canOpen: can({ kind: "project", projectId: p.id }),
        teams: names.teams
          .filter((t) => t.project_id === p.id && can({ kind: "team", teamId: t.id }))
          .map((t) => ({ id: t.id, name: t.name }))
          .sort(byName),
      }))
      .filter((p) => p.canOpen || p.teams.length > 0)
      .sort(byName);
    const canOpen = can({ kind: "department", departmentId: d.id });
    return canOpen || projects.length > 0 ? { id: d.id, name: d.name, canOpen, projects } : null;
  };

  // A division's Departments are reached through its own page.
  const plain = names.departments.filter((d) => !divisionForChiefOfficer(d.chief_officer));
  const positions = [...new Set(plain.map((d) => d.director_position).filter((p): p is string => p !== null))].sort();

  const directors: DirectoryDirector[] = [];
  for (const position of positions) {
    const under = plain.filter((d) => d.director_position === position);
    const canOpen = can({ kind: "director", departmentIds: under.map((d) => d.id) });
    const departments = under
      .map(departmentEntry)
      .filter((d): d is DirectoryDepartment => d !== null)
      .sort(byName);
    if (canOpen || departments.length > 0) {
      directors.push({ position, label: directorLabel(position), canOpen, departments });
    }
  }

  const departments = plain
    .filter((d) => d.director_position === null)
    .map(departmentEntry)
    .filter((d): d is DirectoryDepartment => d !== null)
    .sort(byName);

  return { divisions, directors, departments };
}

export function isEmptyDirectory(d: DashboardDirectory): boolean {
  return d.divisions.length === 0 && d.directors.length === 0 && d.departments.length === 0;
}
