import { describe, expect, it } from "vitest";
import type { OrgSnapshot } from "./orgHierarchy";
import { layoutRadar, placementsFromSnapshot, RANK_RADIUS, type RadarPlacement, type RadarPoint } from "./radarLayout";

const dist = (a: RadarPoint, b: RadarPoint) => Math.hypot(a.x - b.x, a.y - b.y);
const radius = (p: RadarPoint) => Math.hypot(p.x, p.y);

// Two Chief Officers; under CO 2 one Director (10) over two Departments (20,
// 21); Department 20 has Project 30 with Teams 40 and 41, three members each.
const company: RadarPlacement[] = [
  { id: 1, rank: "ceo", path: [] },
  { id: 2, rank: "chief_officer", path: ["co:2"] },
  { id: 3, rank: "chief_officer", path: ["co:3"] },
  { id: 10, rank: "director", path: ["co:2", "dir:10"] },
  { id: 11, rank: "manager", path: ["co:2", "dir:10", "dept:20"] },
  { id: 12, rank: "project_head", path: ["co:2", "dir:10", "dept:20", "proj:30"] },
  { id: 13, rank: "team_lead", path: ["co:2", "dir:10", "dept:20", "proj:30", "team:40"] },
  ...[100, 101, 102].map((id) => ({ id, rank: "member" as const, path: ["co:2", "dir:10", "dept:20", "proj:30", "team:40"] })),
  ...[110, 111, 112].map((id) => ({ id, rank: "member" as const, path: ["co:2", "dir:10", "dept:20", "proj:30", "team:41"] })),
  ...[120, 121].map((id) => ({ id, rank: "member" as const, path: ["co:2", "dir:10", "dept:20"] })),
  ...[130, 131].map((id) => ({ id, rank: "member" as const, path: ["co:2", "dir:10", "dept:21"] })),
  ...[140, 141].map((id) => ({ id, rank: "member" as const, path: ["co:3", "dir:50", "dept:60"] })),
];

describe("layoutRadar", () => {
  const pts = layoutRadar(company);
  const at = (id: number) => pts.get(id)!;

  it("places everyone, inside the scope", () => {
    expect(pts.size).toBe(company.length);
    for (const p of pts.values()) expect(radius(p)).toBeLessThanOrEqual(1);
  });

  it("puts the CEO at the centre and sets distance by rank", () => {
    expect(radius(at(1))).toBe(0);
    expect(radius(at(2))).toBeCloseTo(RANK_RADIUS.chief_officer);
    expect(radius(at(10))).toBeCloseTo(RANK_RADIUS.director);
    expect(radius(at(11))).toBeCloseTo(RANK_RADIUS.manager);
    expect(radius(at(12))).toBeCloseTo(RANK_RADIUS.project_head);
    expect(radius(at(13))).toBeCloseTo(RANK_RADIUS.team_lead);
    expect(Math.abs(radius(at(100)) - RANK_RADIUS.member)).toBeLessThan(0.05);
  });

  it("keeps a Team's members closer to each other than to the next Team", () => {
    const sameTeam = Math.max(dist(at(100), at(101)), dist(at(101), at(102)), dist(at(100), at(102)));
    const otherTeam = Math.min(...[100, 101, 102].flatMap((a) => [110, 111, 112].map((b) => dist(at(a), at(b)))));
    expect(sameTeam).toBeLessThan(otherTeam);
  });

  it("keeps a Department's people closer to each other than to another Department", () => {
    const dept20 = [100, 101, 102, 110, 111, 112, 120, 121];
    const nearestOther = Math.min(...dept20.flatMap((a) => [130, 131].map((b) => dist(at(a), at(b)))));
    expect(dist(at(130), at(131))).toBeLessThan(nearestOther);
  });

  it("keeps a Chief Officer's whole branch away from the other's", () => {
    const branch2 = [100, 101, 102, 110, 111, 112, 120, 121, 130, 131];
    const nearestOther = Math.min(...branch2.flatMap((a) => [140, 141].map((b) => dist(at(a), at(b)))));
    expect(dist(at(140), at(141))).toBeLessThan(nearestOther);
  });

  it("is deterministic", () => {
    expect([...layoutRadar(company)]).toEqual([...pts]);
  });
});

describe("placementsFromSnapshot", () => {
  const person = (id: number, titleKey: string | null, departmentId: number | null, position = "") => [
    id,
    { id, username: `u${id}`, titleKey, titleName: null, titleQualified: false, departmentId, departmentName: null, position },
  ] as const;
  const snapshot = {
    people: new Map([
      person(1, "ceo", null),
      person(2, "chief_officer", null, "Chief Operating Officer"),
      person(10, "director", null),
      person(11, null, 20),
      person(12, null, 20),
      person(13, null, 20),
      person(14, null, 20),
      person(15, null, 20),
      person(16, null, null),
    ]),
    // As loadOrgSnapshot() derives it: Director 10 -> Chief Officer 2.
    boss: new Map([[10, 2]]),
    departments: new Map([[20, { id: 20, managerId: 11, directorId: 10, chiefOfficer: "Chief Operating Officer" }]]),
    projects: new Map([[30, { id: 30, departmentId: 20, headId: 12 }]]),
    teams: new Map([[40, { id: 40, projectId: 30, leadId: 13 }]]),
    teamOfMember: new Map([[14, 40]]),
    projectOfDirect: new Map(),
    teamOfLead: new Map([[13, 40]]),
    projectsHeadedBy: new Map([[12, [30]]]),
    teamsInProject: new Map([[30, [40]]]),
  } as unknown as OrgSnapshot;
  const byId = new Map(placementsFromSnapshot(snapshot).map((p) => [p.id, p]));

  it("walks Team -> Project -> Department -> Director -> Chief Officer", () => {
    expect(byId.get(14)).toEqual({ id: 14, rank: "member", path: ["co:2", "dir:10", "dept:20", "proj:30", "team:40"] });
    expect(byId.get(13)?.rank).toBe("team_lead");
    expect(byId.get(12)).toEqual({ id: 12, rank: "project_head", path: ["co:2", "dir:10", "dept:20", "proj:30"] });
    expect(byId.get(11)).toEqual({ id: 11, rank: "manager", path: ["co:2", "dir:10", "dept:20"] });
    expect(byId.get(15)).toEqual({ id: 15, rank: "member", path: ["co:2", "dir:10", "dept:20"] });
    expect(byId.get(10)).toEqual({ id: 10, rank: "director", path: ["co:2", "dir:10"] });
  });

  it("centres the CEO and groups people with no Department or title together", () => {
    expect(byId.get(1)).toEqual({ id: 1, rank: "ceo", path: [] });
    expect(byId.get(16)).toEqual({ id: 16, rank: "member", path: ["unassigned"] });
  });
});
