import { describe, expect, it } from "vitest";
import type { OrgSnapshot } from "./orgHierarchy";
import { canViewDashboard, type DashboardTarget } from "./dashboardAccess";

// CEO 1. Chief Operating Officer 2 over Directors 10 (Dept 20) and 11
// (Dept 21); Chief Financial Officer 3 over Director 12 (Dept 22). Dept 20:
// Manager 30, member 36 (no Project/Team), Project 40 (Head 31, direct member
// 35) with Team 50 (Lead 32, member 33) and Team 51 (Lead 34). 37 is an
// `admin` role with no title; 38 is a Super Admin.
const person = (id: number, titleKey: string | null, position = "", departmentId: number | null = null) =>
  [id, { id, username: `u${id}`, titleKey, titleName: null, titleQualified: false, departmentId, departmentName: null, position }] as const;

const s = {
  people: new Map([
    person(1, "ceo", "Chief Executive Officer"),
    person(2, "chief_officer", "Chief Operating Officer"),
    person(3, "chief_officer", "Chief Financial Officer"),
    person(10, "director"),
    person(11, "director"),
    person(12, "director"),
    person(30, "manager", "", 20),
    person(31, "project_head", "", 20),
    person(32, "team_lead", "", 20),
    person(33, null, "", 20),
    person(34, "team_lead", "", 20),
    person(35, null, "", 20),
    person(36, null, "", 20),
    person(37, null),
    person(38, null),
  ]),
  boss: new Map(),
  departments: new Map([
    [20, { id: 20, managerId: 30, directorId: 10, chiefOfficer: "Chief Operating Officer" }],
    [21, { id: 21, managerId: null, directorId: 11, chiefOfficer: "Chief Operating Officer" }],
    [22, { id: 22, managerId: null, directorId: 12, chiefOfficer: "Chief Financial Officer" }],
  ]),
  projects: new Map([[40, { id: 40, departmentId: 20, headId: 31 }]]),
  teams: new Map([
    [50, { id: 50, projectId: 40, leadId: 32 }],
    [51, { id: 51, projectId: 40, leadId: 34 }],
  ]),
  teamOfMember: new Map([[33, 50]]),
  projectOfDirect: new Map([[35, 40]]),
  teamOfLead: new Map([
    [32, 50],
    [34, 51],
  ]),
  projectsHeadedBy: new Map([[31, [40]]]),
  teamsInProject: new Map([[40, [50, 51]]]),
} as unknown as OrgSnapshot;

const T = {
  ceo: { kind: "ceo" },
  coo: { kind: "chief_officer", position: "Chief Operating Officer" },
  cfo: { kind: "chief_officer", position: "Chief Financial Officer" },
  dir10: { kind: "director", departmentIds: [20] },
  dir11: { kind: "director", departmentIds: [21] },
  dir12: { kind: "director", departmentIds: [22] },
  dept20: { kind: "department", departmentId: 20 },
  dept21: { kind: "department", departmentId: 21 },
  dept22: { kind: "department", departmentId: 22 },
  project40: { kind: "project", projectId: 40 },
  team50: { kind: "team", teamId: 50 },
  team51: { kind: "team", teamId: 51 },
} satisfies Record<string, DashboardTarget>;
type Key = keyof typeof T;

// Exactly the dashboards `id` may open — every other one must be refused.
function expectOnly(id: number, allowed: Key[], isSuperAdmin = false) {
  for (const key of Object.keys(T) as Key[]) {
    expect([key, canViewDashboard(s, { id, isSuperAdmin }, T[key])]).toEqual([key, allowed.includes(key)]);
  }
}
const ALL = Object.keys(T) as Key[];

describe("canViewDashboard", () => {
  it("lets the Super Admin and the CEO open everything", () => {
    expectOnly(38, ALL, true);
    expectOnly(1, ALL);
  });

  it("gives a Chief Officer their own branch, not the other Chief Officer's or the CEO's", () => {
    expectOnly(2, ["coo", "dir10", "dir11", "dept20", "dept21", "project40", "team50", "team51"]);
  });

  it("gives a Director their own Departments, not a sibling Director's or anything above", () => {
    expectOnly(10, ["dir10", "dept20", "project40", "team50", "team51"]);
  });

  it("gives a Manager their Department and below", () => {
    expectOnly(30, ["dept20", "project40", "team50", "team51"]);
  });

  it("gives a Project Head their Project and its Teams", () => {
    expectOnly(31, ["project40", "team50", "team51"]);
  });

  it("gives a Team Lead only their own Team", () => {
    expectOnly(32, ["team50"]);
  });

  it("gives a Team member their Team and a Project member their Project", () => {
    expectOnly(33, ["team50"]);
    expectOnly(35, ["project40"]);
  });

  it("gives a member with no Team or Project, and an admin with no title, nothing", () => {
    expectOnly(36, []);
    expectOnly(37, []);
  });
});
