import { getDirectReportIds, getKpiPeriodById, hasManagerialRole, listKpisForPeriod } from "@/lib/kpi";
import { computeAutoDisciplineMetrics, listDisciplineDimensions, type AutoMetricKey } from "@/lib/disciplineKpi";
import { listEmployeesWithDetails } from "@/lib/hr";
import { getDepartmentById } from "@/lib/org";
import { query } from "@/lib/db";
import { toMuscatDateInput } from "@/lib/time";
import {
  ReportInputError,
  describeRange,
  idParam,
  oneOfParam,
  type ReportDefinition,
} from "@/lib/reports/context";
import type { ReportColumn, ReportRow, ReportTable } from "@/lib/reports/types";

// "KPIs: scores per employee" (first batch, 2026-11-17), for one KPI period
// of either kind:
//   - goals: each employee's goals, how many are scored, and their average
//     score (1–5), plus every goal in the detail table;
//   - discipline: one row per employee with every dimension: the 8 "auto"
//     metrics computed live (computeAutoDisciplineMetrics, as the KPIs page
//     does) and the rated scores reviewers entered.
// Who's included is the KPIs page's rule: Admin-level sees everyone; anyone
// else with a managerial role sees only their own direct reports.

const VIEWS = ["employees", "goals"] as const;
type View = (typeof VIEWS)[number];

async function visibleEmployeeIds(ctx: Parameters<ReportDefinition["build"]>[1]): Promise<Set<number> | null> {
  if (ctx.isAdmin) return null; // everyone
  return new Set(getDirectReportIds(await ctx.snapshot(), ctx.session.uid));
}

export const kpiReport: ReportDefinition = {
  catalog: {
    key: "kpis",
    label: "KPI scores",
    group: "KPIs",
    description:
      "Scores per employee for one KPI period: goals scored and their average, or every discipline dimension for a discipline period.",
    fields: [
      { key: "periodId", label: "KPI period", type: "source", source: "kpiPeriods", required: true },
      { key: "departmentId", label: "Department", type: "source", source: "departments", allLabel: "All departments" },
      {
        key: "view",
        label: "CSV contents (goals periods)",
        type: "select",
        allLabel: "One row per employee",
        options: [{ value: "goals", label: "One row per goal" }],
      },
    ],
  },

  async canRun(ctx) {
    return ctx.isAdmin || hasManagerialRole(ctx.session.uid);
  },

  async build(params, ctx) {
    const periodId = idParam(params, "periodId", "KPI period");
    if (!periodId) throw new ReportInputError("KPI period is required");
    const departmentId = idParam(params, "departmentId", "Department");
    const view: View = oneOfParam<View>(params, "view", "CSV contents", VIEWS) ?? "employees";

    const [period, employees, allowed, department] = await Promise.all([
      getKpiPeriodById(periodId),
      listEmployeesWithDetails(),
      visibleEmployeeIds(ctx),
      departmentId ? getDepartmentById(departmentId) : Promise.resolve(null),
    ]);
    if (!period) throw new ReportInputError("That KPI period no longer exists");

    const people = employees
      .filter((e) => (allowed ? allowed.has(e.user_id) : true))
      .filter((e) => (departmentId ? e.department_id === departmentId : true));
    const ids = people.map((e) => e.user_id);
    const nameOf = (e: (typeof people)[number]) => e.name || e.username;
    const subtitle = [
      `${period.kind === "discipline" ? "Discipline" : "Goals"} period: ${period.name}`,
      describeRange(period.start_date, period.end_date, ""),
      `Department: ${department?.name ?? "All"}`,
      ctx.isAdmin ? null : "your direct reports",
    ]
      .filter(Boolean)
      .join(" · ");

    if (period.kind === "discipline") {
      const [dimensions, scores] = await Promise.all([
        listDisciplineDimensions(),
        ids.length
          ? query<{ employee_id: number; dimension_id: number; score: number }>(
              `SELECT employee_id, dimension_id, score::float8 AS score FROM discipline_scores
               WHERE period_id = $1 AND employee_id = ANY($2::int[])`,
              [periodId, ids]
            ).then((r) => r.rows)
          : Promise.resolve([]),
      ]);
      // Auto metrics: computed live per person, the same as the KPIs page.
      const metrics = new Map(
        await Promise.all(
          people.map(async (e) => [e.user_id, await computeAutoDisciplineMetrics(e.user_id, period.start_date, period.end_date)] as const)
        )
      );
      const columns: ReportColumn[] = [
        { key: "employee", header: "Employee", type: "text", width: 1.6 },
        { key: "department", header: "Department", type: "text", width: 1.4 },
        ...dimensions.map((d) => ({
          key: `d${d.id}`,
          header: d.scale === "percentage" ? `${d.label} (%)` : `${d.label} (1–5)`,
          type: "number" as const,
          width: 0.9,
        })),
      ];
      const rows: ReportRow[] = people.map((e) => {
        const row: ReportRow = { employee: nameOf(e), department: e.department || null };
        for (const d of dimensions) {
          row[`d${d.id}`] =
            d.category === "auto"
              ? metrics.get(e.user_id)?.[d.key as AutoMetricKey] ?? null
              : scores.find((s) => s.employee_id === e.user_id && s.dimension_id === d.id)?.score ?? null;
        }
        return row;
      });
      const table: ReportTable = {
        kind: "table",
        title: "Discipline scores",
        columns,
        rows,
        emptyText: "No employees to show for these filters.",
      };
      // The CSV keeps every dimension in one table. The PDF splits them into
      // tables of at most 8 dimensions (auto metrics first), since 24+
      // columns don't fit a page.
      const pdfTables: ReportTable[] = [];
      for (const [category, title] of [
        ["auto", "Auto metrics (%)"],
        ["rated", "Rated (1–5)"],
      ] as const) {
        const dims = dimensions.filter((d) => d.category === category);
        for (let i = 0; i < dims.length; i += 8) {
          const chunk = dims.slice(i, i + 8);
          pdfTables.push({
            kind: "table",
            title: dims.length > 8 ? `${title}, part ${i / 8 + 1}` : title,
            columns: [
              { key: "employee", header: "Employee", type: "text", width: 2 },
              ...chunk.map((d) => ({ key: `d${d.id}`, header: d.label, type: "number" as const })),
            ],
            rows,
            emptyText: "No employees to show for these filters.",
          });
        }
      }
      const rated = dimensions.filter((d) => d.category === "rated");
      const fullyRated = people.filter((e) => rated.every((d) => scores.some((s) => s.employee_id === e.user_id && s.dimension_id === d.id)));
      return {
        title: "KPI Scores — Discipline",
        subtitle,
        filenameBase: `kpi-discipline-${period.start_date}-to-${period.end_date}`,
        landscape: true,
        summary: [
          { label: "Employees", value: String(people.length) },
          { label: "Fully rated", value: `${fullyRated.length} / ${people.length}` },
          { label: "Dimensions", value: String(dimensions.length) },
          { label: "Period status", value: period.status === "open" ? "Open" : "Closed" },
        ],
        sections: pdfTables,
        csv: table,
      };
    }

    const goals = await listKpisForPeriod(periodId, ids);
    const employeeRows: ReportRow[] = people.map((e) => {
      const mine = goals.filter((g) => g.employee_id === e.user_id);
      const scored = mine.filter((g) => g.score !== null);
      const avg = scored.length ? scored.reduce((s, g) => s + (g.score ?? 0), 0) / scored.length : null;
      return {
        employee: nameOf(e),
        username: e.username,
        department: e.department || null,
        goals: mine.length,
        scored: scored.length,
        pending: mine.length - scored.length,
        average: avg === null ? null : Math.round(avg * 100) / 100,
      };
    });
    const byId = new Map(people.map((e) => [e.user_id, e]));
    const employeesTable: ReportTable = {
      kind: "table",
      title: "Per employee",
      columns: [
        { key: "employee", header: "Employee", type: "text", width: 1.8 },
        { key: "username", header: "Username", type: "text", width: 1.2 },
        { key: "department", header: "Department", type: "text", width: 1.8 },
        { key: "goals", header: "Goals", type: "integer" },
        { key: "scored", header: "Scored", type: "integer" },
        { key: "pending", header: "Pending", type: "integer" },
        { key: "average", header: "Average score (1–5)", type: "number", width: 1.2 },
      ],
      rows: employeeRows,
      emptyText: "No employees to show for these filters.",
    };
    const goalsTable: ReportTable = {
      kind: "table",
      title: "Goals",
      columns: [
        { key: "employee", header: "Employee", type: "text", width: 1.4 },
        { key: "title", header: "Goal", type: "text", width: 2 },
        { key: "target", header: "Target", type: "text", width: 1.4 },
        { key: "weight", header: "Weight", type: "number", width: 0.6 },
        { key: "status", header: "Status", type: "text", width: 0.7 },
        { key: "score", header: "Score", type: "number", width: 0.6 },
        { key: "comment", header: "Score comment", type: "text", width: 1.8 },
        { key: "set_by", header: "Set by", type: "text", width: 0.9 },
        { key: "scored_by", header: "Scored by", type: "text", width: 0.9 },
        { key: "scored_on", header: "Scored on", type: "date", width: 0.9 },
      ],
      rows: goals.map((g) => {
        const person = byId.get(g.employee_id);
        return {
          employee: person ? nameOf(person) : g.employee_username,
          title: g.title,
          target: g.target,
          weight: g.weight,
          status: g.status === "scored" ? "Scored" : "Pending",
          score: g.score,
          comment: g.score_comment || null,
          set_by: g.set_by_username,
          scored_by: g.scored_by_username,
          scored_on: g.scored_at ? toMuscatDateInput(new Date(g.scored_at)) : null,
        };
      }),
      emptyText: "No goals set in this period for these employees.",
    };
    const scoredGoals = goals.filter((g) => g.score !== null);
    return {
      title: "KPI Scores — Goals",
      subtitle,
      filenameBase: `kpi-goals-${period.start_date}-to-${period.end_date}`,
      landscape: true,
      summary: [
        { label: "Employees", value: String(people.length) },
        { label: "Goals", value: String(goals.length) },
        { label: "Scored", value: `${scoredGoals.length} / ${goals.length}` },
        {
          label: "Average score",
          value: scoredGoals.length
            ? (scoredGoals.reduce((s, g) => s + (g.score ?? 0), 0) / scoredGoals.length).toFixed(2)
            : "—",
        },
      ],
      sections: [employeesTable, goalsTable],
      csv: view === "goals" ? goalsTable : employeesTable,
    };
  },
};
