import { describe, expect, it, vi } from "vitest";

// One record opened by id (0.5.31): the same Team/Project rule as the lists.

vi.mock("@/lib/orgHierarchy", () => ({
  // zz_lead (uid 7) leads team 20; zz_head (uid 8) heads project 3 (teams 30, 31).
  loadOrgSnapshot: async () => ({
    people: new Map(),
    boss: new Map(),
    teamOfMember: new Map(),
    projectOfDirect: new Map(),
    teamOfLead: new Map([[7, 20]]),
    projectsHeadedBy: new Map([[8, [3]]]),
    teamsInProject: new Map([[3, [30, 31]]]),
  }),
}));

import { isRecordInScope } from "@/lib/orgScope";
import { canViewScopedRecord } from "@/lib/recordAccess";

const untagged = { project_id: null, team_id: null };

describe("isRecordInScope", () => {
  it("matches the lists' rule", () => {
    const team20 = { kind: "scoped" as const, projectIds: [], teamIds: [20] };
    expect(isRecordInScope({ kind: "all" }, { project_id: 1, team_id: 2 })).toBe(true);
    expect(isRecordInScope(team20, untagged)).toBe(true);
    expect(isRecordInScope(team20, { project_id: 3, team_id: 20 })).toBe(true);
    expect(isRecordInScope(team20, { project_id: 3, team_id: 21 })).toBe(false);
    expect(isRecordInScope(team20, { project_id: 3, team_id: null })).toBe(false);
    expect(isRecordInScope({ kind: "scoped", projectIds: [3], teamIds: [] }, { project_id: 3, team_id: null })).toBe(true);
  });
});

describe("canViewScopedRecord", () => {
  it("lets Admin-level see everything", async () => {
    expect(await canViewScopedRecord({ uid: 1, role: "admin" }, { project_id: 9, team_id: 99 })).toBe(true);
  });

  it("keeps a Team Lead to their own team (and untagged records)", async () => {
    const lead = { uid: 7, role: "user" as const };
    expect(await canViewScopedRecord(lead, { project_id: 3, team_id: 20 })).toBe(true);
    expect(await canViewScopedRecord(lead, untagged)).toBe(true);
    expect(await canViewScopedRecord(lead, { project_id: 3, team_id: 30 })).toBe(false);
  });

  it("lets a Project Head see every team of their project, and nothing else", async () => {
    const head = { uid: 8, role: "user" as const };
    expect(await canViewScopedRecord(head, { project_id: 3, team_id: 31 })).toBe(true);
    expect(await canViewScopedRecord(head, { project_id: 3, team_id: null })).toBe(true);
    expect(await canViewScopedRecord(head, { project_id: 4, team_id: 40 })).toBe(false);
  });
});
