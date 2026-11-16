import { query } from "@/lib/db";
import { countedPeriodEnd, countLeaveDays } from "@/lib/hrDisplay";
import { listPublicHolidays } from "@/lib/hr";
import { getStandardShiftStartTime } from "@/lib/settings";
import { toMuscatDateInput, toMuscatTimeInput } from "@/lib/time";
import { listKpiPeriods, type KpiPeriodRow } from "@/lib/kpi";

// Employee Productivity & Discipline KPIs, Phase 1 (docs/erp-v5-roadmap.md).
// Scoped via AskUserQuestion: a "Discipline" tab on the existing KPI page,
// reusing kpi_periods (see lib/kpi.ts's `kind` column) rather than a new
// periods table, monthly cadence, per-dimension scale, same reporting-chain
// reviewer as the goal-based system. See db/schema.sql's own comment above
// discipline_dimensions/discipline_scores for the full design rationale.

export type DisciplineDimensionCategory = "auto" | "rated";
export type DisciplineDimensionScale = "percentage" | "rating_1_5";

export type DisciplineDimensionRow = {
  id: number;
  key: string;
  label: string;
  category: DisciplineDimensionCategory;
  scale: DisciplineDimensionScale;
  sort_order: number;
};

export async function listDisciplineDimensions(): Promise<DisciplineDimensionRow[]> {
  const res = await query<DisciplineDimensionRow>(
    `SELECT id, key, label, category, scale, sort_order FROM discipline_dimensions ORDER BY sort_order ASC`
  );
  return res.rows;
}

export type DisciplineScoreRow = {
  id: number;
  period_id: number;
  employee_id: number;
  dimension_id: number;
  score: number;
  comment: string;
  scored_by: number | null;
  scored_by_username: string | null;
  scored_at: Date;
};

export async function getDisciplineScores(periodId: number, employeeId: number): Promise<DisciplineScoreRow[]> {
  const res = await query<DisciplineScoreRow>(
    `SELECT s.id, s.period_id, s.employee_id, s.dimension_id, s.score::float8 AS score, s.comment,
            s.scored_by, u.username AS scored_by_username, s.scored_at
     FROM discipline_scores s
     LEFT JOIN users u ON u.id = s.scored_by
     WHERE s.period_id = $1 AND s.employee_id = $2`,
    [periodId, employeeId]
  );
  return res.rows;
}

// Upsert one dimension's rated score — mirrors kpi.ts's scoreKpi (a
// repeatable action, not one-way: a reviewer can correct a mistake any
// time the period stays open; closing the period is what locks it, same
// precedent). `dimensionId` must be a "rated" dimension — the route
// validates this before calling in, not here (same split as the rest of
// this app: routes own input validation, lib owns the write).
export async function upsertDisciplineScore(input: {
  periodId: number;
  employeeId: number;
  dimensionId: number;
  score: number;
  comment: string;
  scoredBy: number;
}): Promise<DisciplineScoreRow> {
  const res = await query<{ id: number }>(
    `INSERT INTO discipline_scores (period_id, employee_id, dimension_id, score, comment, scored_by, scored_at)
     VALUES ($1, $2, $3, $4, $5, $6, now())
     ON CONFLICT (period_id, employee_id, dimension_id)
     DO UPDATE SET score = $4, comment = $5, scored_by = $6, scored_at = now(), updated_at = now()
     RETURNING id`,
    [input.periodId, input.employeeId, input.dimensionId, input.score, input.comment, input.scoredBy]
  );
  const scores = await getDisciplineScores(input.periodId, input.employeeId);
  const created = scores.find((s) => s.id === res.rows[0].id);
  if (!created) throw new Error("Failed to load the saved score");
  return created;
}

// Every employee with at least one rated score recorded this period — the
// population for the "period closed" summary email. Unlike Goals (which
// emails on every individual set/score action), Discipline batches: up to
// 16 per-dimension saves per employee would otherwise mean up to 16 emails
// each, so nothing is sent until the period closes.
export async function getDisciplineScoredEmployeeIds(periodId: number): Promise<number[]> {
  const res = await query<{ employee_id: number }>(
    `SELECT DISTINCT employee_id FROM discipline_scores WHERE period_id = $1`,
    [periodId]
  );
  return res.rows.map((r) => r.employee_id);
}

export type DisciplineScoreSummaryRow = { dimensionLabel: string; score: number; comment: string };

// One employee's full set of rated scores for a period, with the dimension
// label joined in directly (the email template needs the label, not the
// bare id `getDisciplineScores` returns).
export async function getDisciplineScoreSummary(periodId: number, employeeId: number): Promise<DisciplineScoreSummaryRow[]> {
  const res = await query<{ label: string; score: number; comment: string }>(
    `SELECT d.label, s.score::float8 AS score, s.comment
     FROM discipline_scores s JOIN discipline_dimensions d ON d.id = s.dimension_id
     WHERE s.period_id = $1 AND s.employee_id = $2
     ORDER BY d.sort_order ASC`,
    [periodId, employeeId]
  );
  return res.rows.map((r) => ({ dimensionLabel: r.label, score: r.score, comment: r.comment }));
}

export type AutoMetricKey =
  | "punctuality"
  | "attendance"
  | "unplanned_absence"
  | "leave_utilization"
  | "task_completion"
  | "on_time_delivery"
  | "goal_achievement"
  | "overtime_pattern";

// null = not enough data in this period to compute a meaningful rate (e.g.
// zero attendance rows, zero assigned steps) — shown as "N/A", not 0%,
// since 0% would misleadingly read as "scored zero" rather than "nothing to
// measure yet".
export type AutoMetrics = Record<AutoMetricKey, number | null>;

function pct(numerator: number, denominator: number): number | null {
  if (denominator <= 0) return null;
  return Math.round((numerator / denominator) * 1000) / 10; // one decimal
}

// Computes the 8 "auto" dimensions for one employee over [periodStart,
// periodEnd] (inclusive "YYYY-MM-DD" date strings, same shape as a KPI
// period's own start_date/end_date) — live, never stored, same "derive,
// don't duplicate" rule as an employee's overall Goals score. Each metric
// reads from exactly the table that already owns that data; nothing new is
// introduced except the standard-shift-start-time setting (used for
// Punctuality/Overtime Pattern, the only two with no existing baseline to
// compare against).
export async function computeAutoDisciplineMetrics(
  employeeId: number,
  periodStart: string,
  periodEnd: string
): Promise<AutoMetrics> {
  const [holidays, shiftStart, attendance, leaveRequests, stepRows, goalRows] = await Promise.all([
    listPublicHolidays(),
    getStandardShiftStartTime(),
    query<{ work_date: string; check_in_at: Date; check_out_at: Date | null }>(
      `SELECT to_char(work_date, 'YYYY-MM-DD') AS work_date, check_in_at, check_out_at
       FROM attendance_records WHERE user_id = $1 AND work_date BETWEEN $2 AND $3`,
      [employeeId, periodStart, periodEnd]
    ),
    query<{ start_date: string; end_date: string; status: string }>(
      `SELECT to_char(start_date, 'YYYY-MM-DD') AS start_date, to_char(end_date, 'YYYY-MM-DD') AS end_date, status
       FROM leave_requests WHERE user_id = $1 AND status = 'approved' AND start_date <= $3 AND end_date >= $2`,
      [employeeId, periodStart, periodEnd]
    ),
    query<{ status: string; completed_at: Date | null; due_at: Date }>(
      // "completed_at" here is when the assignee handed it in (entered Review
      // Needed, 0.4.77) — only the manager's Done finishes a task, but how
      // long it took runs to the hand-in. Done without a review: the Done time.
      // A task is due at its due time — its end_at (0.4.78; it used to be its
      // start), and that's also what puts it in a period.
      `SELECT e.status, COALESCE(e.review_requested_at, e.completed_at) AS completed_at,
              COALESCE(e.end_at, e.start_at) AS due_at
       FROM steps s JOIN events e ON e.id = s.event_id
       WHERE e.assignee_id = $1 AND s.step_type = 'task'
         AND COALESCE(e.end_at, e.start_at) BETWEEN $2::date AND ($3::date + interval '1 day')`,
      [employeeId, periodStart, periodEnd]
    ),
    query<{ score: number | null }>(
      `SELECT k.score::float8 AS score
       FROM kpis k JOIN kpi_periods p ON p.id = k.period_id
       WHERE k.employee_id = $1 AND k.status = 'scored' AND p.kind = 'goals'
         AND p.start_date <= $3 AND p.end_date >= $2`,
      [employeeId, periodStart, periodEnd]
    ),
  ]);

  const holidayDates = holidays.map((h) => h.holiday_date);
  const presentDays = attendance.rows.length;

  // Attendance / Unplanned Absence / Leave Utilization count only working
  // days that have finished (countedPeriodEnd): while a period is still
  // running, every remaining day would otherwise count as an unplanned
  // absence — mid-month, perfect attendance so far read as ~60% Attendance.
  // A period that's over is counted whole, same as before.
  const countedEnd = countedPeriodEnd(periodStart, periodEnd, toMuscatDateInput(new Date()));
  const workingDays = countedEnd ? countLeaveDays(periodStart, countedEnd, holidayDates) : 0;
  const presentCountedDays = countedEnd ? attendance.rows.filter((r) => r.work_date <= countedEnd).length : 0;
  const approvedLeaveDays = countedEnd
    ? leaveRequests.rows.reduce((sum, r) => {
        const from = r.start_date > periodStart ? r.start_date : periodStart;
        const to = r.end_date < countedEnd ? r.end_date : countedEnd;
        return from > to ? sum : sum + countLeaveDays(from, to, holidayDates);
      }, 0)
    : 0;

  // Punctuality: a 15-minute grace period past the standard start time —
  // without one, a single-minute difference in clock sync would unfairly
  // flag an on-time arrival as late.
  const GRACE_MINUTES = 15;
  const [shiftH, shiftM] = shiftStart.split(":").map(Number);
  const graceTotalMinutes = shiftH * 60 + shiftM + GRACE_MINUTES;
  const onTimeDays = attendance.rows.filter((r) => {
    const [h, m] = toMuscatTimeInput(new Date(r.check_in_at)).split(":").map(Number);
    return h * 60 + m <= graceTotalMinutes;
  }).length;

  // Overtime Pattern: checked out more than 8.5 hours (a standard day plus a
  // 30-minute lunch buffer) after checking in.
  const OVERTIME_THRESHOLD_MINUTES = 8.5 * 60;
  const checkedOutRows = attendance.rows.filter((r) => r.check_out_at !== null);
  const overtimeDays = checkedOutRows.filter((r) => {
    const minutesWorked = (new Date(r.check_out_at!).getTime() - new Date(r.check_in_at).getTime()) / 60_000;
    return minutesWorked > OVERTIME_THRESHOLD_MINUTES;
  }).length;

  const doneSteps = stepRows.rows.filter((s) => s.status === "done");
  // Task Completion counts only tasks already due, plus any finished early —
  // same "hasn't happened yet" rule as the day-based metrics above: a task
  // due later in the period isn't incomplete yet.
  const now = new Date();
  const dueOrDoneSteps = stepRows.rows.filter((s) => s.status === "done" || new Date(s.due_at) <= now);
  const onTimeSteps = doneSteps.filter((s) => s.completed_at !== null && new Date(s.completed_at) <= new Date(s.due_at));

  const scoredGoals = goalRows.rows.filter((g) => g.score !== null);
  const metGoals = scoredGoals.filter((g) => (g.score ?? 0) >= 3);

  return {
    punctuality: pct(onTimeDays, presentDays),
    attendance: pct(presentCountedDays, workingDays),
    unplanned_absence: pct(Math.max(0, workingDays - presentCountedDays - approvedLeaveDays), workingDays),
    leave_utilization: pct(approvedLeaveDays, workingDays),
    task_completion: pct(doneSteps.length, dueOrDoneSteps.length),
    on_time_delivery: pct(onTimeSteps.length, doneSteps.length),
    goal_achievement: pct(metGoals.length, scoredGoals.length),
    overtime_pattern: pct(overtimeDays, checkedOutRows.length),
  };
}

export type DisciplineCompletionStats = {
  period: KpiPeriodRow;
  total: number;
  scored: number;
  completionRate: number; // 0-100, rounded
  averageScore: number | null; // null if nothing's been scored yet
};

// Discipline's equivalent of kpi.ts's getCurrentKpiCompletionStats() — same
// "most recent open period, else most recent overall, else null" rule.
// Unlike Goals (where a `kpis` row only exists once a manager explicitly
// sets that goal, so COUNT(*) is a real denominator), no dimension is ever
// "assigned" to an employee here — all 16 rated dimensions are always in
// scope for every employee (the no-role-gating decision from this phase's
// scoping). So `total` is every employee × every rated dimension, and
// `scored` is how many of those cells actually have a discipline_scores
// row for this period. Feeds the same two dashboards as Goals' stats —
// CEO overview and the HR department panel — shown as a second, clearly
// labeled "Discipline" figure alongside "Goals", not merged into one
// number (the two completion rates mean different things and conflating
// them would be misleading).
// Org-hierarchy dashboard redesign: `departmentIds`, when given, restricts
// both the employee count (the `total` denominator) and the scored rows to
// employees whose employee_details.department_id is one of these — same
// convention as kpi.ts's getCurrentKpiCompletionStats.
export async function getCurrentDisciplineCompletionStats(departmentIds?: number[]): Promise<DisciplineCompletionStats | null> {
  const periods = await listKpiPeriods("discipline"); // already ordered by start_date DESC
  const period = periods.find((p) => p.status === "open") ?? periods[0] ?? null;
  if (!period) return null;

  const scoped = departmentIds && departmentIds.length > 0;
  const [employeeRes, ratedDimensionRes, scoreRes] = await Promise.all([
    query<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM employee_details ${scoped ? "WHERE department_id = ANY($1::int[])" : ""}`,
      scoped ? [departmentIds] : []
    ),
    query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM discipline_dimensions WHERE category = 'rated'`),
    query<{ scored: number; avg_score: number | null }>(
      `SELECT COUNT(*)::int AS scored, AVG(s.score)::float8 AS avg_score
       FROM discipline_scores s
       ${scoped ? "JOIN employee_details ed ON ed.user_id = s.employee_id" : ""}
       WHERE s.period_id = $1 ${scoped ? "AND ed.department_id = ANY($2::int[])" : ""}`,
      scoped ? [period.id, departmentIds] : [period.id]
    ),
  ]);

  const total = (employeeRes.rows[0]?.n ?? 0) * (ratedDimensionRes.rows[0]?.n ?? 0);
  const row = scoreRes.rows[0] ?? { scored: 0, avg_score: null };
  return {
    period,
    total,
    scored: row.scored,
    completionRate: total > 0 ? Math.round((row.scored / total) * 100) : 0,
    averageScore: row.avg_score,
  };
}
