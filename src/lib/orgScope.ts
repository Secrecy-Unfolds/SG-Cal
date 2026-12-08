import { query } from "@/lib/db";
import type { OrgSnapshot } from "@/lib/orgHierarchy";

// v4 per-record Team/Project narrowing (docs/erp-v4-roadmap.md's
// "Visibility & access control"). This sits INSIDE canAccessModule's
// existing Department-wide gate — a "scoped" result never widens who can
// open a module at all, it only narrows which of that module's records a
// plain Officer/Team Lead/Project Head sees once inside it.
export type RecordScope = { kind: "all" } | { kind: "scoped"; projectIds: number[]; teamIds: number[] };

// Admin-level is checked by the caller before this (session.role never
// reaches here). Within a Department's module: its own Manager/Director
// keep seeing everything, unchanged from today — narrowing is additive,
// never a regression for a role that already had full access. A Project
// Head sees every Team in every Project they head, plus the bare project
// ids (so untagged-but-project-level rows also match). A Team Lead or
// plain Team member sees only their own Team (full detail) — a Lead's
// *sibling*-Team summary is a separate, dashboard-only aggregate (see
// listSiblingTeamSummary below), not a widening of this filter. A direct
// Project member with no Team sees their Project's bare (team-less) rows
// only. Anyone with no Team/Project role/membership at all — the
// confirmed default for "no Project/Team structure exists yet" — sees
// everything, exactly like today.
export function getRecordScopeForUser(snapshot: OrgSnapshot, userId: number): RecordScope {
  const person = snapshot.people.get(userId);
  if (person?.titleKey === "manager" || person?.titleKey === "director") return { kind: "all" };

  const headedProjects = snapshot.projectsHeadedBy.get(userId);
  if (headedProjects?.length) {
    const teamIds = headedProjects.flatMap((p) => snapshot.teamsInProject.get(p) ?? []);
    return { kind: "scoped", projectIds: headedProjects, teamIds };
  }
  const ledTeam = snapshot.teamOfLead.get(userId);
  if (ledTeam !== undefined) return { kind: "scoped", projectIds: [], teamIds: [ledTeam] };
  const memberTeam = snapshot.teamOfMember.get(userId);
  if (memberTeam !== undefined) return { kind: "scoped", projectIds: [], teamIds: [memberTeam] };
  const directProject = snapshot.projectOfDirect.get(userId);
  if (directProject !== undefined) return { kind: "scoped", projectIds: [directProject], teamIds: [] };
  return { kind: "all" };
}

// Every sibling Team in the same Project(s) as a Team Lead, excluding
// their own Team — the ids a dashboard-only aggregate (counts/totals, no
// row-level detail) should summarize. Empty for anyone who isn't a Team
// Lead, or whose Project has no other Teams.
export function getSiblingTeamIds(snapshot: OrgSnapshot, userId: number): number[] {
  const ledTeam = snapshot.teamOfLead.get(userId);
  if (ledTeam === undefined) return [];
  for (const [projectId, teamIds] of snapshot.teamsInProject) {
    if (teamIds.includes(ledTeam)) return teamIds.filter((id) => id !== ledTeam);
  }
  return [];
}

// Dashboard-only aggregate for a Team Lead's sibling Teams (see
// getSiblingTeamIds above) — a row COUNT per sibling Team across one or
// more of this module's scoped tables, never row-level detail. `tables`
// is always a fixed, internally-supplied list of literal table names
// (e.g. ["purchase_orders", "purchase_requisitions"]) — never derived
// from any request input, so building the SQL by direct interpolation is
// safe here (there is no user-controlled string reaching this function).
export async function getSiblingTeamCounts(teamIds: number[], tables: string[]): Promise<Map<number, number>> {
  const result = new Map<number, number>(teamIds.map((id) => [id, 0]));
  if (teamIds.length === 0 || tables.length === 0) return result;
  const unionSql = tables.map((t) => `SELECT team_id FROM ${t} WHERE team_id = ANY($1::int[])`).join(" UNION ALL ");
  const res = await query<{ team_id: number; cnt: string }>(
    `SELECT team_id, COUNT(*) AS cnt FROM (${unionSql}) combined GROUP BY team_id`,
    [teamIds]
  );
  for (const row of res.rows) result.set(row.team_id, Number(row.cnt));
  return result;
}

// Org-hierarchy dashboard redesign — resolves the real department_id for a
// record being created in one of the four modules that previously had no
// department attribution at all (Purchase Orders, Inventory Items,
// Accounting Transactions). A record already tagged with a Project is
// already transitively department-attributable (projects.department_id is
// NOT NULL), so that always wins over whatever `departmentId` was passed —
// a scoped record can never silently disagree with its own Project/Team.
// Falls through to Team (via the team's own Project), then to the
// caller-supplied `departmentId` (the explicit picker, used only when
// nothing else determines it). Sales has no Project/Team concept, so it
// never calls this — its department_id is always the explicit value.
export async function resolveDepartmentId(input: {
  departmentId?: number | null;
  projectId?: number | null;
  teamId?: number | null;
}): Promise<number | null> {
  if (input.projectId) {
    const res = await query<{ department_id: number }>(`SELECT department_id FROM projects WHERE id = $1`, [input.projectId]);
    if (res.rows[0]) return res.rows[0].department_id;
  }
  if (input.teamId) {
    const res = await query<{ department_id: number }>(
      `SELECT p.department_id FROM teams t JOIN projects p ON p.id = t.project_id WHERE t.id = $1`,
      [input.teamId]
    );
    if (res.rows[0]) return res.rows[0].department_id;
  }
  return input.departmentId ?? null;
}

// The one-record form of scopeWhereClause below, the same rule: untagged
// rows are visible to everyone in the module, tagged rows only to a scope
// holding their project or team (0.5.31: a record opened by id).
export function isRecordInScope(scope: RecordScope, row: { project_id: number | null; team_id: number | null }): boolean {
  if (scope.kind === "all") return true;
  if (row.project_id === null && row.team_id === null) return true;
  return (
    (row.project_id !== null && scope.projectIds.includes(row.project_id)) ||
    (row.team_id !== null && scope.teamIds.includes(row.team_id))
  );
}

// SQL fragment + params for filtering a listX() query by a RecordScope —
// shared across every scoped table so the "untagged rows stay visible to
// everyone" rule (today's default) can't drift between call sites.
// `alias` is the table's own SQL alias (e.g. "po" for purchase_orders).
export function scopeWhereClause(
  scope: RecordScope,
  alias: string,
  paramOffset: number
): { clause: string; params: [number[], number[]] } | null {
  if (scope.kind === "all") return null;
  return {
    clause: `(${alias}.project_id IS NULL AND ${alias}.team_id IS NULL)
      OR ${alias}.project_id = ANY($${paramOffset}::int[]) OR ${alias}.team_id = ANY($${paramOffset + 1}::int[])`,
    params: [scope.projectIds, scope.teamIds],
  };
}
