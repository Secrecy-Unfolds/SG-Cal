import { describe, expect, it } from "vitest";
import type { OrgSnapshot } from "./orgHierarchy";
import { divisionScope, isEmptyScope } from "./divisionScope";

// Engineering = Departments 20 and 21 (Head of Engineering 2). Dept 20:
// Director 10, Manager 30, plain member 36, Project 40 (Head 31, direct
// member 35) with Team 50 (Lead 32, member 33). Dept 21: Director 11, no
// Projects. Dept 22 is outside the division (Chief Financial Officer 3,
// Director 12) with Project 41 / Team 51 (Lead 34). 1 is the CEO, 38 a Super
// Admin, 37 an `admin` role with no title.
const person = (id: number, titleKey: string | null, position = "", departmentId: number | null = null) =>
  [id, { id, username: `u${id}`, titleKey, titleName: null, titleQualified: false, departmentId, departmentName: null, position }] as const;

const s = {
  people: new Map([
    person(1, "ceo", "Chief Executive Officer"),
    person(2, "chief_officer", "Head of Engineering"),
    person(3, "chief_officer", "Chief Financial Officer"),
    person(10, "director"),
    person(11, "director"),
    person(12, "director"),
    person(30, "manager", "", 20),
    person(31, "project_head", "", 20),
    person(32, "team_lead", "", 20),
    person(33, null, "", 20),
    person(34, "team_lead", "", 22),
    person(35, null, "", 20),
    person(36, null, "", 20),
    person(37, null),
    person(38, null),
  ]),
  boss: new Map(),
  departments: new Map([
    [20, { id: 20, managerId: 30, directorId: 10, chiefOfficer: "Head of Engineering" }],
    [21, { id: 21, managerId: null, directorId: 11, chiefOfficer: "Head of Engineering" }],
    [22, { id: 22, managerId: null, directorId: 12, chiefOfficer: "Chief Financial Officer" }],
  ]),
  projects: new Map([
    [40, { id: 40, departmentId: 20, headId: 31 }],
    [41, { id: 41, departmentId: 22, headId: null }],
  ]),
  teams: new Map([
    [50, { id: 50, projectId: 40, leadId: 32 }],
    [51, { id: 51, projectId: 41, leadId: 34 }],
  ]),
  teamOfMember: new Map([[33, 50]]),
  projectOfDirect: new Map([[35, 40]]),
  teamOfLead: new Map([
    [32, 50],
    [34, 51],
  ]),
  projectsHeadedBy: new Map([[31, [40]]]),
  teamsInProject: new Map([
    [40, [50]],
    [41, [51]],
  ]),
} as unknown as OrgSnapshot;

const ENGINEERING = [20, 21];
const scopeOf = (id: number, isSuperAdmin = false) => divisionScope(s, { id, isSuperAdmin }, ENGINEERING);
const ALL = { departmentIds: [20, 21], projectIds: [40], teamIds: [50] };

describe("divisionScope", () => {
  it("gives the Super Admin, the CEO and the division's Chief Officer all of it", () => {
    expect(scopeOf(38, true)).toEqual(ALL);
    expect(scopeOf(1)).toEqual(ALL);
    expect(scopeOf(2)).toEqual(ALL);
  });

  it("never reaches outside the division, even for someone who can see everything", () => {
    const scope = scopeOf(1);
    expect(scope.departmentIds).not.toContain(22);
    expect(scope.projectIds).not.toContain(41);
    expect(scope.teamIds).not.toContain(51);
  });

  it("gives a Director and a Manager their own Department with its Projects and Teams", () => {
    expect(scopeOf(10)).toEqual({ departmentIds: [20], projectIds: [40], teamIds: [50] });
    expect(scopeOf(11)).toEqual({ departmentIds: [21], projectIds: [], teamIds: [] });
    expect(scopeOf(30)).toEqual({ departmentIds: [20], projectIds: [40], teamIds: [50] });
  });

  it("gives a Project Head their Project and its Teams, not the Department", () => {
    expect(scopeOf(31)).toEqual({ departmentIds: [], projectIds: [40], teamIds: [50] });
  });

  it("gives a direct Project member their Project only, and a Team Lead or member their Team only", () => {
    expect(scopeOf(35)).toEqual({ departmentIds: [], projectIds: [40], teamIds: [] });
    expect(scopeOf(32)).toEqual({ departmentIds: [], projectIds: [], teamIds: [50] });
    expect(scopeOf(33)).toEqual({ departmentIds: [], projectIds: [], teamIds: [50] });
  });

  it("gives nothing to a plain member, another Chief Officer, a Director elsewhere, or a bare admin role", () => {
    for (const id of [36, 3, 12, 37, 34]) expect(isEmptyScope(scopeOf(id))).toBe(true);
  });
});
