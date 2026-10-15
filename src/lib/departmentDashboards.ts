import { query } from "@/lib/db";
import { getCurrentKpiCompletionStats } from "@/lib/kpi";
import { getCurrentDisciplineCompletionStats } from "@/lib/disciplineKpi";
import { formatMoney } from "@/lib/procurementDisplay";
import type { DepartmentRow } from "@/lib/orgDisplay";
import type { ProjectRow } from "@/lib/projectDisplay";
import type { ChartPoint } from "@/components/hud/PanelChart";

// Org-hierarchy dashboard redesign (Department -> Director -> Chief
// Officer -> CEO). Previously every panel here except Projects queried
// company-wide, so every Department's dashboard showed identical
// HR/Accounting/Procurement/Inventory/Sales figures — only Projects
// (projects.department_id) was ever genuinely scoped. Phase 0 added a real
// department_id to purchase_orders, inventory_items,
// accounting_transactions and sales_orders (derived from a tagged
// Project/Team when one exists, explicit otherwise); every panel below
// now filters by it for real.
//
// Every panel function takes `departmentIds: number[]`, not a single id —
// a Department's own page passes one id; a Director/Chief Officer page
// passes every department under it, reusing these exact same functions
// for its rollup rather than duplicating the aggregation logic (the
// approved plan's own requirement). Each panel also carries an optional
// `chart` for a quick trend/breakdown — money trends are charted as
// record COUNTS, not summed amounts, so a department transacting in more
// than one currency never gets a chart silently blending them together
// (the app's existing, deliberate "never blend currencies" rule); the
// headline stats above the chart stay exact per-currency figures,
// unchanged.

export type PanelStat = { label: string; value: string | number };
export type PanelChartSpec = { type: "line" | "bar"; points: ChartPoint[]; valueLabel?: string };
export type DepartmentPanel = { title: string; href?: string; stats: PanelStat[]; chart?: PanelChartSpec };

// Totals per currency as "x OMR · y USD", never added across currencies.
function perCurrency(map: Map<string, number>): string {
  if (map.size === 0) return "—";
  return Array.from(map, ([c, v]) => formatMoney(v, c)).join(" · ");
}

// Every panel's own raw queries share this rule: a real, non-empty
// `departmentIds` narrows to exactly those departments (a Department's own
// page, or a Director/Chief Officer's rollup); an empty array means no
// department filter was requested at all, so every row counts — including
// rows still unattributed (department_id IS NULL), the same "no filter
// shows everything" rule monthlyCounts()/getCurrentKpiCompletionStats()/
// getCurrentDisciplineCompletionStats() already follow. `$1` must actually
// appear in the SQL text for Postgres to infer its type, so the filter
// clause (and its placeholder) is omitted entirely rather than padded with
// an unused param — see monthlyCounts()'s own comment for the same issue.
function deptFilter(column: string, departmentIds: number[]): { clause: string; params: unknown[] } {
  return departmentIds.length > 0 ? { clause: `${column} = ANY($1::int[])`, params: [departmentIds] } : { clause: "TRUE", params: [] };
}

// Zero-filled count per month for the last 6 months (this month inclusive),
// from any table with a `department_id` column and a date column —
// `table`/`dateCol` are always fixed, literal values supplied by this
// file's own call sites, never user input. Omitting `departmentIds`
// (the CEO overview's own company-wide trend charts) counts every row
// regardless of department, including any still-unattributed ones from
// before the Phase 0 migration.
export async function monthlyCounts(table: string, dateCol: string, departmentIds?: number[], months = 6): Promise<ChartPoint[]> {
  const scoped = departmentIds && departmentIds.length > 0;
  // $1 must actually appear in the SQL text for Postgres to infer its
  // type — when unscoped, the department filter (and its placeholder)
  // is omitted entirely, so `months` shifts down to $1 instead of a
  // dangling, unreferenced $1 ("could not determine data type of
  // parameter $1").
  const res = await query<{ label: string; value: number }>(
    scoped
      ? `SELECT to_char(m, 'Mon') AS label,
                (SELECT COUNT(*) FROM ${table} x WHERE date_trunc('month', x.${dateCol}) = m AND x.department_id = ANY($1::int[]))::int AS value
         FROM generate_series(date_trunc('month', CURRENT_DATE) - ($2::int - 1) * INTERVAL '1 month', date_trunc('month', CURRENT_DATE), INTERVAL '1 month') m
         ORDER BY m`
      : `SELECT to_char(m, 'Mon') AS label,
                (SELECT COUNT(*) FROM ${table} x WHERE date_trunc('month', x.${dateCol}) = m)::int AS value
         FROM generate_series(date_trunc('month', CURRENT_DATE) - ($1::int - 1) * INTERVAL '1 month', date_trunc('month', CURRENT_DATE), INTERVAL '1 month') m
         ORDER BY m`,
    scoped ? [departmentIds, months] : [months]
  );
  return res.rows;
}

async function hrPanel(departmentIds: number[]): Promise<DepartmentPanel> {
  const employeeFilter = deptFilter("department_id", departmentIds);
  const edFilter = deptFilter("ed.department_id", departmentIds);
  // getCurrentKpiCompletionStats/getCurrentDisciplineCompletionStats
  // already treat an empty departmentIds as "no filter" themselves (see
  // their own comments) — [] passed straight through, not special-cased
  // here.
  const [employeeRes, checkedInRes, leaveRes, goalStats, disciplineStats, attendanceChart] = await Promise.all([
    query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM employee_details WHERE ${employeeFilter.clause}`, employeeFilter.params),
    query<{ n: number }>(
      `SELECT COUNT(DISTINCT a.user_id)::int AS n
       FROM attendance_records a JOIN employee_details ed ON ed.user_id = a.user_id
       WHERE a.work_date = CURRENT_DATE AND ${edFilter.clause}`,
      edFilter.params
    ),
    query<{ n: number }>(
      `SELECT COUNT(*)::int AS n
       FROM leave_requests lr JOIN employee_details ed ON ed.user_id = lr.user_id
       WHERE lr.status = 'pending' AND ${edFilter.clause}`,
      edFilter.params
    ),
    getCurrentKpiCompletionStats(departmentIds),
    getCurrentDisciplineCompletionStats(departmentIds),
    query<{ label: string; value: number }>(
      `SELECT to_char(d::date, 'Dy') AS label,
              (SELECT COUNT(DISTINCT a.user_id) FROM attendance_records a JOIN employee_details ed ON ed.user_id = a.user_id
               WHERE a.work_date = d::date AND ${edFilter.clause})::int AS value
       FROM generate_series(CURRENT_DATE - INTERVAL '6 days', CURRENT_DATE, INTERVAL '1 day') d
       ORDER BY d`,
      edFilter.params
    ),
  ]);

  return {
    title: "HR",
    href: "/hr",
    stats: [
      { label: "Employee records", value: employeeRes.rows[0]?.n ?? 0 },
      { label: "Checked in today", value: checkedInRes.rows[0]?.n ?? 0 },
      { label: "Leave requests pending", value: leaveRes.rows[0]?.n ?? 0 },
      // Phase 5: the current Goals KPI period's completion, if one has ever
      // been opened. Labeled "Goals" (not just "KPIs") now that Discipline
      // KPIs are a separate figure below — see docs/handover.md's 0.4.14
      // entry for why these two aren't merged into one number.
      ...(goalStats
        ? [
            { label: `Goals scored (${goalStats.period.name})`, value: `${goalStats.completionRate}% (${goalStats.scored}/${goalStats.total})` },
            { label: "Average goal score", value: goalStats.averageScore === null ? "—" : `${goalStats.averageScore.toFixed(1)}/5` },
          ]
        : []),
      ...(disciplineStats
        ? [
            {
              label: `Discipline scored (${disciplineStats.period.name})`,
              value: `${disciplineStats.completionRate}% (${disciplineStats.scored}/${disciplineStats.total})`,
            },
            { label: "Average discipline score", value: disciplineStats.averageScore === null ? "—" : `${disciplineStats.averageScore.toFixed(1)}/5` },
          ]
        : []),
    ],
    chart: { type: "bar", points: attendanceChart.rows, valueLabel: "present" },
  };
}

async function accountingPanel(departmentIds: number[]): Promise<DepartmentPanel> {
  const filter = deptFilter("department_id", departmentIds);
  const [rows, chart] = await Promise.all([
    query<{ currency: string; type: "income" | "expense"; status: string; amount: string }>(
      `SELECT currency, type, status, amount FROM accounting_transactions WHERE ${filter.clause}`,
      filter.params
    ),
    monthlyCounts("accounting_transactions", "date", departmentIds),
  ]);
  const net = new Map<string, number>();
  let pendingApprovals = 0;
  for (const t of rows.rows) {
    if (t.status === "pending") pendingApprovals++;
    if (t.status !== "approved") continue;
    const signed = t.type === "income" ? parseFloat(t.amount) : -parseFloat(t.amount);
    net.set(t.currency, (net.get(t.currency) ?? 0) + signed);
  }
  return {
    title: "Accounting",
    href: "/accounting",
    stats: [
      { label: "Net (approved)", value: perCurrency(net) },
      { label: "Expenses awaiting approval", value: pendingApprovals },
      { label: "Transactions logged", value: rows.rows.length },
    ],
    chart: { type: "line", points: chart, valueLabel: "transactions" },
  };
}

async function procurementPanel(departmentIds: number[]): Promise<DepartmentPanel> {
  const filter = deptFilter("department_id", departmentIds);
  const [rows, chart] = await Promise.all([
    query<{ status: string }>(`SELECT status FROM purchase_orders WHERE ${filter.clause}`, filter.params),
    monthlyCounts("purchase_orders", "order_date", departmentIds),
  ]);
  return {
    title: "Procurement",
    href: "/procurement",
    stats: [
      { label: "Open purchase orders", value: rows.rows.filter((o) => o.status === "ordered" || o.status === "in_transit").length },
      { label: "In transit or customs", value: rows.rows.filter((o) => o.status === "in_transit").length },
      { label: "Received", value: rows.rows.filter((o) => o.status === "received").length },
    ],
    chart: { type: "bar", points: chart, valueLabel: "POs" },
  };
}

async function inventoryPanel(departmentIds: number[]): Promise<DepartmentPanel> {
  const filter = deptFilter("department_id", departmentIds);
  const rows = await query<{ asset_type: string; currency: string; current_value: string | null; purchase_cost: string | null }>(
    `SELECT asset_type, currency, current_value, purchase_cost FROM inventory_items WHERE ${filter.clause}`,
    filter.params
  );
  const value = new Map<string, number>();
  const byType = new Map<string, number>();
  for (const item of rows.rows) {
    const v = parseFloat(item.current_value ?? item.purchase_cost ?? "0");
    if (Number.isFinite(v)) value.set(item.currency, (value.get(item.currency) ?? 0) + v);
    byType.set(item.asset_type, (byType.get(item.asset_type) ?? 0) + 1);
  }
  return {
    title: "Inventory",
    href: "/inventory",
    stats: [
      { label: "Items", value: rows.rows.length },
      { label: "Value", value: perCurrency(value) },
      { label: "Depreciating assets", value: byType.get("depreciating") ?? 0 },
    ],
    // Item count by asset type — a breakdown, not a trend (inventory
    // values aren't historically snapshotted anywhere in this schema).
    chart: {
      type: "bar",
      points: ["fixed", "depreciating", "consumable"].map((t) => ({ label: t, value: byType.get(t) ?? 0 })),
      valueLabel: "items",
    },
  };
}

async function salesPanel(departmentIds: number[]): Promise<DepartmentPanel> {
  const filter = deptFilter("so.department_id", departmentIds);
  const [rows, chart] = await Promise.all([
    query<{ status: string; currency: string; total: string }>(
      `SELECT so.status, so.currency, COALESCE(SUM(soi.line_amount), 0) AS total
       FROM sales_orders so LEFT JOIN sales_order_items soi ON soi.order_id = so.id
       WHERE ${filter.clause}
       GROUP BY so.id, so.status, so.currency`,
      filter.params
    ),
    monthlyCounts("sales_orders", "order_date", departmentIds),
  ]);
  const sum = (statuses: string[]) => {
    const map = new Map<string, number>();
    for (const r of rows.rows) {
      if (!statuses.includes(r.status)) continue;
      map.set(r.currency, (map.get(r.currency) ?? 0) + parseFloat(r.total));
    }
    return map;
  };
  const count = (statuses: string[]) => rows.rows.filter((r) => statuses.includes(r.status)).length;
  return {
    title: "Sales",
    href: "/sales",
    stats: [
      { label: "Open orders", value: count(["draft", "confirmed"]) },
      { label: "Open value", value: perCurrency(sum(["draft", "confirmed"])) },
      { label: "Invoiced", value: perCurrency(sum(["invoiced"])) },
    ],
    chart: { type: "bar", points: chart, valueLabel: "orders" },
  };
}

function projectsPanel(projects: ProjectRow[]): DepartmentPanel {
  const budget = new Map<string, number>();
  for (const p of projects) {
    if (p.budget === null) continue;
    budget.set(p.currency, (budget.get(p.currency) ?? 0) + parseFloat(p.budget));
  }
  return {
    title: "Projects",
    stats: [
      { label: "Projects", value: projects.length },
      { label: "Active", value: projects.filter((p) => p.status === "active").length },
      { label: "Budget", value: perCurrency(budget) },
    ],
  };
}

const MODULE_PANEL: Record<string, (departmentIds: number[]) => Promise<DepartmentPanel>> = {
  hr: hrPanel,
  accounting: accountingPanel,
  procurement: procurementPanel,
  inventory: inventoryPanel,
  sales: salesPanel,
};

// `departments` is every Department whose figures should be rolled into
// these panels — one for a Department's own page, every Department under
// a Director/Chief Officer for their rollup pages. A module's panel shows
// if ANY of these Departments maps to it, aggregated across just the ones
// that do (a rollup naturally mixes Departments with different module
// sets). `projects` is the combined project list for all of them.
export async function getDepartmentPanels(departments: DepartmentRow[], projects: ProjectRow[]): Promise<DepartmentPanel[]> {
  const departmentIds = departments.map((d) => d.id);
  const moduleKeysUnion = new Set<string>();
  for (const d of departments) for (const k of d.module_keys) moduleKeysUnion.add(k);
  // Module order is fixed (hr, accounting, procurement, inventory, sales),
  // not the order the modules were attached in.
  const order = ["hr", "accounting", "procurement", "inventory", "sales"];
  const modules = order.filter((k) => moduleKeysUnion.has(k));
  const panels = await Promise.all(modules.map((k) => MODULE_PANEL[k](departmentIds)));
  // Shown whenever at least one Department is involved, like the module
  // panels above — projectsPanel already handles zero projects gracefully
  // (0 counts, "—" budget), so no length check needed.
  panels.push(projectsPanel(projects));
  return panels;
}
