import { query } from "@/lib/db";
import { loadOrgSnapshot, type OrgSnapshot } from "@/lib/orgHierarchy";
import { isAdminLevel, type UserRole } from "@/lib/users";

// KPI system, Phase 1: review periods + manager-set goals. Scoring (Phase 2)
// reuses the `status`/`score`/`score_comment`/`scored_by`/`scored_at` columns
// already in the schema, so no further migration is needed when that lands.

export type KpiPeriodStatus = "open" | "closed";
// "goals" = the original manager-set-goal periods (unchanged, still the
// default everywhere a caller doesn't pass `kind`); "discipline" = the
// Employee Productivity & Discipline KPIs' own periods (Phase 1,
// docs/erp-v5-roadmap.md) — same table/shape, deliberately not a separate
// one, so the existing open/closed period UI pattern didn't need
// reinventing, just a `kind` filter.
export type KpiPeriodKind = "goals" | "discipline";

export function isKpiPeriodKind(v: unknown): v is KpiPeriodKind {
  return v === "goals" || v === "discipline";
}

export type KpiPeriodRow = {
  id: number;
  name: string;
  start_date: string;
  end_date: string;
  status: KpiPeriodStatus;
  kind: KpiPeriodKind;
  created_by: number | null;
  created_by_username: string | null;
  goal_count: number;
  created_at: Date;
};

const PERIOD_SELECT = `
  SELECT p.id, p.name, to_char(p.start_date, 'YYYY-MM-DD') AS start_date,
         to_char(p.end_date, 'YYYY-MM-DD') AS end_date, p.status, p.kind,
         p.created_by, u.username AS created_by_username,
         (SELECT COUNT(*)::int FROM kpis k WHERE k.period_id = p.id) AS goal_count,
         p.created_at
  FROM kpi_periods p
  LEFT JOIN users u ON u.id = p.created_by
`;

export async function listKpiPeriods(kind: KpiPeriodKind = "goals"): Promise<KpiPeriodRow[]> {
  const res = await query<KpiPeriodRow>(`${PERIOD_SELECT} WHERE p.kind = $1 ORDER BY p.start_date DESC`, [kind]);
  return res.rows;
}

export async function getKpiPeriodById(id: number): Promise<KpiPeriodRow | null> {
  const res = await query<KpiPeriodRow>(`${PERIOD_SELECT} WHERE p.id = $1`, [id]);
  return res.rows[0] ?? null;
}

export async function createKpiPeriod(
  input: { name: string; startDate: string; endDate: string; kind?: KpiPeriodKind },
  createdBy: number
): Promise<KpiPeriodRow> {
  const res = await query<{ id: number }>(
    `INSERT INTO kpi_periods (name, start_date, end_date, created_by, kind) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [input.name, input.startDate, input.endDate, createdBy, input.kind ?? "goals"]
  );
  const created = await getKpiPeriodById(res.rows[0].id);
  if (!created) throw new Error("Failed to load created period");
  return created;
}

// Close/reopen. Which roles may call this is enforced by the route (Admin-level
// to close, Super-Admin-only to reopen — docs/erp-v5-roadmap.md), not here.
export async function setKpiPeriodStatus(id: number, status: KpiPeriodStatus): Promise<boolean> {
  const res = await query(`UPDATE kpi_periods SET status = $1, updated_at = now() WHERE id = $2`, [status, id]);
  return (res.rowCount ?? 0) > 0;
}

export type KpiRow = {
  id: number;
  period_id: number;
  employee_id: number;
  employee_username: string;
  set_by: number | null;
  set_by_username: string | null;
  title: string;
  description: string;
  target: string;
  weight: number | null;
  status: "pending" | "scored";
  score: number | null;
  score_comment: string;
  scored_by: number | null;
  scored_by_username: string | null;
  scored_at: Date | null;
  created_at: Date;
};

const KPI_SELECT = `
  SELECT k.id, k.period_id, k.employee_id, eu.username AS employee_username,
         k.set_by, su.username AS set_by_username,
         k.title, k.description, k.target, k.weight::float8 AS weight, k.status,
         k.score::float8 AS score, k.score_comment,
         k.scored_by, scu.username AS scored_by_username, k.scored_at, k.created_at
  FROM kpis k
  JOIN users eu ON eu.id = k.employee_id
  LEFT JOIN users su ON su.id = k.set_by
  LEFT JOIN users scu ON scu.id = k.scored_by
`;

export async function listKpisForPeriod(periodId: number, employeeIds?: number[]): Promise<KpiRow[]> {
  if (employeeIds && employeeIds.length === 0) return [];
  const params: unknown[] = [periodId];
  let where = `k.period_id = $1`;
  if (employeeIds) {
    params.push(employeeIds);
    where += ` AND k.employee_id = ANY($2)`;
  }
  const res = await query<KpiRow>(`${KPI_SELECT} WHERE ${where} ORDER BY eu.username ASC, k.id ASC`, params);
  return res.rows;
}

export async function getKpiById(id: number): Promise<KpiRow | null> {
  const res = await query<KpiRow>(`${KPI_SELECT} WHERE k.id = $1`, [id]);
  return res.rows[0] ?? null;
}

export async function createKpi(input: {
  periodId: number;
  employeeId: number;
  title: string;
  description: string;
  target: string;
  weight: number | null;
  setBy: number;
}): Promise<KpiRow> {
  const res = await query<{ id: number }>(
    `INSERT INTO kpis (period_id, employee_id, set_by, title, description, target, weight)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [input.periodId, input.employeeId, input.setBy, input.title, input.description, input.target, input.weight]
  );
  const created = await getKpiById(res.rows[0].id);
  if (!created) throw new Error("Failed to load created KPI");
  return created;
}

// Editing the goal itself (title/description/target/weight) — not scoring,
// that's Phase 2. Only while the KPI is still pending; the route also checks
// the period is still open before calling this.
export async function updateKpiGoal(
  id: number,
  input: { title: string; description: string; target: string; weight: number | null }
): Promise<boolean> {
  const res = await query(
    `UPDATE kpis SET title = $1, description = $2, target = $3, weight = $4, updated_at = now()
     WHERE id = $5 AND status = 'pending'`,
    [input.title, input.description, input.target, input.weight, id]
  );
  return (res.rowCount ?? 0) > 0;
}

export async function deleteKpi(id: number): Promise<boolean> {
  const res = await query(`DELETE FROM kpis WHERE id = $1`, [id]);
  return (res.rowCount ?? 0) > 0;
}

// Phase 2: the "mark" step. Sets (or resets) the score + comment. Works
// whether the KPI is currently pending or already scored — re-scoring is
// allowed any time its period stays open; closing the period is what locks
// it (docs/erp-v5-roadmap.md's "mark" step is a repeatable action, not a
// one-way transition, so a manager can correct a mistake before closing).
export async function scoreKpi(
  id: number,
  input: { score: number; comment: string; scoredBy: number }
): Promise<boolean> {
  const res = await query(
    `UPDATE kpis SET status = 'scored', score = $1, score_comment = $2, scored_by = $3, scored_at = now(), updated_at = now()
     WHERE id = $4`,
    [input.score, input.comment, input.scoredBy, id]
  );
  return (res.rowCount ?? 0) > 0;
}

export type MyKpiRow = KpiRow & {
  period_name: string;
  period_status: KpiPeriodStatus;
  period_start_date: string;
  period_end_date: string;
};

// Phase 3: the employee's own read-only view, across every period they have
// at least one goal in (most recent period first). No manager/Admin check —
// always scoped to the caller's own id by the route, never a param.
export async function listMyKpis(employeeId: number): Promise<MyKpiRow[]> {
  const res = await query<MyKpiRow>(
    `SELECT p.name AS period_name, p.status AS period_status,
            to_char(p.start_date, 'YYYY-MM-DD') AS period_start_date,
            to_char(p.end_date, 'YYYY-MM-DD') AS period_end_date,
            k.id, k.period_id, k.employee_id, eu.username AS employee_username,
            k.set_by, su.username AS set_by_username,
            k.title, k.description, k.target, k.weight::float8 AS weight, k.status,
            k.score::float8 AS score, k.score_comment,
            k.scored_by, scu.username AS scored_by_username, k.scored_at, k.created_at
     FROM kpis k
     JOIN kpi_periods p ON p.id = k.period_id
     JOIN users eu ON eu.id = k.employee_id
     LEFT JOIN users su ON su.id = k.set_by
     LEFT JOIN users scu ON scu.id = k.scored_by
     WHERE k.employee_id = $1
     ORDER BY p.start_date DESC, k.id ASC`,
    [employeeId]
  );
  return res.rows;
}

export type TeamKpiSummaryRow = { employee_id: number; employee_username: string; pending: number; scored: number; total: number };

// Phase 4: a manager's "My Team" summary — pending vs. scored counts per
// direct report for one period, aggregate-only (no row-level KPI detail),
// same shape as the existing Team Lead "sibling Teams" dashboard summary.
// `employeeIds` is always computed by the caller from the live reporting
// chain (or the full user list for Admin-level), never trusted from the
// client — see GET /api/kpis/team-summary. An employee with zero KPIs that
// period still appears, via the LEFT JOIN, with all-zero counts.
export async function getTeamKpiSummary(periodId: number, employeeIds: number[]): Promise<TeamKpiSummaryRow[]> {
  if (employeeIds.length === 0) return [];
  const res = await query<TeamKpiSummaryRow>(
    `SELECT u.id AS employee_id, u.username AS employee_username,
            COUNT(k.id) FILTER (WHERE k.status = 'pending')::int AS pending,
            COUNT(k.id) FILTER (WHERE k.status = 'scored')::int AS scored,
            COUNT(k.id)::int AS total
     FROM users u
     LEFT JOIN kpis k ON k.employee_id = u.id AND k.period_id = $1
     WHERE u.id = ANY($2)
     GROUP BY u.id, u.username
     ORDER BY u.username ASC`,
    [periodId, employeeIds]
  );
  return res.rows;
}

export type KpiCompletionStats = {
  period: KpiPeriodRow;
  total: number;
  scored: number;
  completionRate: number; // 0-100, rounded
  averageScore: number | null; // null if nothing's been scored yet
};

// Phase 5: completion for "the current period" — the most recent open
// period, falling back to the most recent period overall if none is open
// (so a just-closed period's final numbers don't just disappear), or null
// if no period has ever been opened. Feeds the HR department panel and the
// CEO overview. Org-hierarchy dashboard redesign: `departmentIds`, when
// given, restricts to goals belonging to employees whose
// employee_details.department_id is one of these — a single id for a
// Department's own dashboard, every department under a Director/Chief
// Officer for their rollups, or omitted entirely for the company-wide CEO
// figure (unchanged behavior, every existing call site).
export async function getCurrentKpiCompletionStats(departmentIds?: number[]): Promise<KpiCompletionStats | null> {
  const periods = await listKpiPeriods(); // already ordered by start_date DESC
  const period = periods.find((p) => p.status === "open") ?? periods[0] ?? null;
  if (!period) return null;

  const scoped = departmentIds && departmentIds.length > 0;
  const res = await query<{ total: number; scored: number; avg_score: number | null }>(
    `SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE k.status = 'scored')::int AS scored,
            AVG(k.score) FILTER (WHERE k.status = 'scored')::float8 AS avg_score
     FROM kpis k
     ${scoped ? "JOIN employee_details ed ON ed.user_id = k.employee_id" : ""}
     WHERE k.period_id = $1 ${scoped ? "AND ed.department_id = ANY($2::int[])" : ""}`,
    scoped ? [period.id, departmentIds] : [period.id]
  );
  const row = res.rows[0] ?? { total: 0, scored: 0, avg_score: null };
  return {
    period,
    total: row.total,
    scored: row.scored,
    completionRate: row.total > 0 ? Math.round((row.scored / row.total) * 100) : 0,
    averageScore: row.avg_score,
  };
}

// Whether to show the "My KPIs" card on Profile at all — most employees have
// never had a goal set, same "only render if there's something to show" rule
// Profile's MyTeamCard already follows.
export async function hasAnyKpis(employeeId: number): Promise<boolean> {
  const res = await query<{ ok: boolean }>(`SELECT EXISTS(SELECT 1 FROM kpis WHERE employee_id = $1) AS ok`, [employeeId]);
  return res.rows[0]?.ok ?? false;
}

// ---- Reporting-chain helpers for "who may set/edit whose goals" ----
// A DIRECT report only (one level), not the whole subtree
// (lib/orgHierarchy.ts's getSubordinateIds) — matches the confirmed rule: a
// Team Lead scores their Team, a Project Head their direct members, a
// Department's Manager everyone else in the Department, never someone two
// levels down who already has their own Team Lead or Project Head.
export function isDirectReportOf(snapshot: OrgSnapshot, managerId: number, employeeId: number): boolean {
  return snapshot.boss.get(employeeId) === managerId;
}

// Shared by every write route that touches one employee's KPI (edit/delete a
// goal, score it): Admin-level, or whoever currently manages this employee —
// checked live against today's reporting chain, not against who originally
// set the goal, so a reassigned employee's new manager can still act on it
// (docs/erp-v5-roadmap.md's "mid-period reassignment" open item).
export async function canManageEmployeeKpis(session: { uid: number; role: UserRole }, employeeId: number): Promise<boolean> {
  if (isAdminLevel(session.role)) return true;
  const snapshot = await loadOrgSnapshot();
  return isDirectReportOf(snapshot, session.uid, employeeId);
}

export function getDirectReportIds(snapshot: OrgSnapshot, managerId: number): number[] {
  const ids: number[] = [];
  for (const [id, bossId] of snapshot.boss) {
    if (bossId === managerId) ids.push(id);
  }
  return ids;
}

// Cheap existence check for nav visibility — does this person hold any role
// that places someone directly under them (Department Manager, Project Head,
// Team Lead)? Avoids loading the full org snapshot just to decide whether to
// show the "KPIs" nav item, the same way layout.tsx already skips extra
// queries for Admin-level.
export async function hasManagerialRole(userId: number): Promise<boolean> {
  const res = await query<{ ok: boolean }>(
    `SELECT EXISTS(
       SELECT 1 FROM departments WHERE manager_id = $1
       UNION SELECT 1 FROM projects WHERE project_head_id = $1
       UNION SELECT 1 FROM teams WHERE team_lead_id = $1
     ) AS ok`,
    [userId]
  );
  return res.rows[0]?.ok ?? false;
}
