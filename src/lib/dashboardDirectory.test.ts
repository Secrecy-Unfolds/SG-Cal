import { describe, expect, it } from "vitest";
import type { OrgSnapshot } from "./orgHierarchy";
import { buildDashboardDirectory, isEmptyDirectory, type DirectoryNames } from "./dashboardDirectory";

// lib/dashboardDirectory.ts (0.5.40): Organization → Dashboards, the
// sidebar's old Department picker. The rules come from lib/dashboardAccess.ts.
//
// Engineering (a division) = Department 20 (Head of Engineering 2, Director 10,
// Manager 30). Department 22 (Chief Financial Officer 3, "Director of
// Finance" 12, Manager 31) has Project 41 (Head 32) with Team 51 (Lead 33)
// and Project 42 with no Head. Department 23 sits under the same Director
// position but nobody runs it. Department 24 has no Director position
// (Manager 34). 1 is the CEO, 38 a Super Admin, 37 an `admin` role with no
// title.
const person = (id: number, titleKey: string | null, position = "", departmentId: number | null = null) =>
  [id, { id, username: `u${id}`, titleKey, titleName: null, titleQualified: false, departmentId, departmentName: null, position }] as const;

const s = {
  people: new Map([
    person(1, "ceo", "Chief Executive Officer"),
    person(2, "chief_officer", "Head of Engineering"),
    person(3, "chief_officer", "Chief Financial Officer"),
    person(10, "director"),
    person(12, "director"),
    person(30, "manager", "", 20),
    person(31, "manager", "", 22),
    person(32, "project_head", "", 22),
    person(33, "team_lead", "", 22),
    person(34, "manager", "", 24),
    person(37, null),
    person(38, null),
  ]),
  boss: new Map(),
  departments: new Map([
    [20, { id: 20, managerId: 30, directorId: 10, chiefOfficer: "Head of Engineering" }],
    [22, { id: 22, managerId: 31, directorId: 12, chiefOfficer: "Chief Financial Officer" }],
    [23, { id: 23, managerId: null, directorId: null, chiefOfficer: "Chief Financial Officer" }],
    [24, { id: 24, managerId: 34, directorId: null, chiefOfficer: null }],
  ]),
  projects: new Map([
    [41, { id: 41, departmentId: 22, headId: 32 }],
    [42, { id: 42, departmentId: 22, headId: null }],
  ]),
  teams: new Map([[51, { id: 51, projectId: 41, leadId: 33 }]]),
  teamOfMember: new Map(),
  projectOfDirect: new Map(),
  teamOfLead: new Map([[33, 51]]),
  projectsHeadedBy: new Map([[32, [41]]]),
  teamsInProject: new Map([[41, [51]]]),
} as unknown as OrgSnapshot;

const names: DirectoryNames = {
  departments: [
    { id: 20, name: "Systems Engineering", director_position: "Director, Engineering & R&D", chief_officer: "Head of Engineering" },
    { id: 22, name: "Accounting", director_position: "Director of Finance", chief_officer: "Chief Financial Officer" },
    { id: 23, name: "Treasury", director_position: "Director of Finance", chief_officer: "Chief Financial Officer" },
    { id: 24, name: "Front Office", director_position: null, chief_officer: null },
  ],
  projects: [
    { id: 41, name: "Audit prep", department_id: 22 },
    { id: 42, name: "Archive", department_id: 22 },
  ],
  teams: [{ id: 51, name: "Close team", project_id: 41 }],
};

const dirFor = (id: number, isSuperAdmin = false) => buildDashboardDirectory(s, { id, isSuperAdmin }, names);

describe("buildDashboardDirectory", () => {
  it("gives the Super Admin everything: the division, each Director with their Departments, and the rest", () => {
    const d = dirFor(38, true);
    expect(d.divisions).toEqual([{ slug: "engineering", label: "Engineering" }]);
    expect(d.directors).toHaveLength(1);
    expect(d.directors[0]).toMatchObject({ position: "Director of Finance", label: "Finance", canOpen: true });
    expect(d.directors[0].departments.map((x) => x.name)).toEqual(["Accounting", "Treasury"]);
    const accounting = d.directors[0].departments[0];
    expect(accounting.projects.map((p) => [p.name, p.canOpen, p.teams.map((t) => t.name)])).toEqual([
      ["Archive", true, []],
      ["Audit prep", true, ["Close team"]],
    ]);
    expect(d.departments.map((x) => x.name)).toEqual(["Front Office"]);
  });

  it("never lists a division's Departments on their own", () => {
    const all = dirFor(1);
    const listed = [...all.directors.flatMap((g) => g.departments), ...all.departments].map((x) => x.id);
    expect(listed).not.toContain(20);
    expect(all.divisions.map((v) => v.slug)).toEqual(["engineering"]);
  });

  it("gives a Manager their own Department, with its Projects and Teams, under a heading they can't open", () => {
    const d = dirFor(31);
    expect(d.divisions).toEqual([]);
    expect(d.directors).toHaveLength(1);
    expect(d.directors[0].canOpen).toBe(false);
    expect(d.directors[0].departments.map((x) => [x.name, x.canOpen])).toEqual([["Accounting", true]]);
    expect(d.departments).toEqual([]);
  });

  it("gives a Project Head their Project inside a Department they can't open", () => {
    const d = dirFor(32);
    const [accounting] = d.directors[0].departments;
    expect(accounting).toMatchObject({ name: "Accounting", canOpen: false });
    expect(accounting.projects.map((p) => [p.name, p.canOpen, p.teams.map((t) => t.name)])).toEqual([
      ["Audit prep", true, ["Close team"]],
    ]);
  });

  it("gives a Team Lead just their Team, under headings that don't open", () => {
    const d = dirFor(33);
    const [accounting] = d.directors[0].departments;
    expect(accounting.canOpen).toBe(false);
    expect(accounting.projects).toEqual([{ id: 41, name: "Audit prep", canOpen: false, teams: [{ id: 51, name: "Close team" }] }]);
  });

  it("gives the division's people the division only", () => {
    const d = dirFor(30);
    expect(d.divisions.map((v) => v.slug)).toEqual(["engineering"]);
    expect(isEmptyDirectory({ ...d, divisions: [] })).toBe(true);
  });

  it("is empty for an `admin` with no title, which grants no dashboard", () => {
    expect(isEmptyDirectory(dirFor(37))).toBe(true);
  });
});
