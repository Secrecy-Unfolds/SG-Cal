import { query } from "@/lib/db";
import { listAllAttendance, listAllLeaveRequests } from "@/lib/hr";
import { listPurchaseOrders } from "@/lib/purchaseOrders";
import { listInventoryItems } from "@/lib/inventory";
import { listTransactions } from "@/lib/accounting";
import { getSalesDashboard } from "@/lib/sales";
import { getCurrentKpiCompletionStats } from "@/lib/kpi";
import { toMuscatDateInput } from "@/lib/time";
import { formatMoney } from "@/lib/procurementDisplay";
import type { DepartmentRow } from "@/lib/orgDisplay";
import type { ProjectRow } from "@/lib/projectDisplay";

// Custom panels for the departments that have real data behind them: one per
// module the Department maps to, plus a Projects panel for every Department
// (2026-10-12: always shown now, even with zero projects, same as the module
// panels — previously hidden when a Department had none). A Department with
// no mapped modules still gets the Projects panel and keeps the generic page
// otherwise. Each panel is a title and a list of figures; money is always
// shown per currency.

export type PanelStat = { label: string; value: string | number };
export type DepartmentPanel = { title: string; href?: string; stats: PanelStat[] };

// Totals per currency as "x OMR · y USD", never added across currencies.
function perCurrency(map: Map<string, number>): string {
  if (map.size === 0) return "—";
  return Array.from(map, ([c, v]) => formatMoney(v, c)).join(" · ");
}

async function hrPanel(): Promise<DepartmentPanel> {
  const todayKey = toMuscatDateInput(new Date());
  const [employeeRes, leave, attendance, kpiStats] = await Promise.all([
    query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM employee_details`),
    listAllLeaveRequests(),
    listAllAttendance(),
    getCurrentKpiCompletionStats(),
  ]);
  const checkedIn = new Set(attendance.filter((a) => a.work_date === todayKey).map((a) => a.user_id)).size;
  return {
    title: "HR",
    href: "/hr",
    stats: [
      { label: "Employee records", value: employeeRes.rows[0]?.n ?? 0 },
      { label: "Checked in today", value: checkedIn },
      { label: "Leave requests pending", value: leave.filter((r) => r.status === "pending").length },
      // Phase 5: the current KPI period's completion, if one has ever been opened.
      ...(kpiStats
        ? [
            { label: `KPIs scored (${kpiStats.period.name})`, value: `${kpiStats.completionRate}% (${kpiStats.scored}/${kpiStats.total})` },
            { label: "Average KPI score", value: kpiStats.averageScore === null ? "—" : `${kpiStats.averageScore.toFixed(1)}/5` },
          ]
        : []),
    ],
  };
}

async function accountingPanel(): Promise<DepartmentPanel> {
  const transactions = await listTransactions();
  const net = new Map<string, number>();
  let pendingApprovals = 0;
  for (const t of transactions) {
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
      { label: "Transactions logged", value: transactions.length },
    ],
  };
}

async function procurementPanel(): Promise<DepartmentPanel> {
  const orders = await listPurchaseOrders();
  return {
    title: "Procurement",
    href: "/procurement",
    stats: [
      { label: "Open purchase orders", value: orders.filter((o) => o.status === "ordered" || o.status === "in_transit").length },
      { label: "In transit or customs", value: orders.filter((o) => o.status === "in_transit").length },
      { label: "Received", value: orders.filter((o) => o.status === "received").length },
    ],
  };
}

async function inventoryPanel(): Promise<DepartmentPanel> {
  const items = await listInventoryItems();
  const value = new Map<string, number>();
  for (const item of items) {
    const v = parseFloat(item.current_value ?? item.purchase_cost ?? "0");
    if (!Number.isFinite(v)) continue;
    value.set(item.currency, (value.get(item.currency) ?? 0) + v);
  }
  return {
    title: "Inventory",
    href: "/inventory",
    stats: [
      { label: "Items", value: items.length },
      { label: "Value", value: perCurrency(value) },
      { label: "Depreciating assets", value: items.filter((i) => i.asset_type === "depreciating").length },
    ],
  };
}

async function salesPanel(): Promise<DepartmentPanel> {
  const data = await getSalesDashboard();
  const sum = (statuses: string[]) => {
    const map = new Map<string, number>();
    for (const r of data.byStatus) {
      if (!statuses.includes(r.status)) continue;
      map.set(r.currency, (map.get(r.currency) ?? 0) + r.total);
    }
    return map;
  };
  const count = (statuses: string[]) =>
    data.byStatus.filter((r) => statuses.includes(r.status)).reduce((s, r) => s + r.count, 0);
  return {
    title: "Sales",
    href: "/sales",
    stats: [
      { label: "Open orders", value: count(["draft", "confirmed"]) },
      { label: "Open value", value: perCurrency(sum(["draft", "confirmed"])) },
      { label: "Invoiced", value: perCurrency(sum(["invoiced"])) },
    ],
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

const MODULE_PANEL: Record<string, () => Promise<DepartmentPanel>> = {
  hr: hrPanel,
  accounting: accountingPanel,
  procurement: procurementPanel,
  inventory: inventoryPanel,
  sales: salesPanel,
};

export async function getDepartmentPanels(department: DepartmentRow, projects: ProjectRow[]): Promise<DepartmentPanel[]> {
  // Module order is fixed (hr, accounting, procurement, inventory, sales),
  // not the order the modules were attached in.
  const order = ["hr", "accounting", "procurement", "inventory", "sales"];
  const modules = order.filter((k) => department.module_keys.includes(k as DepartmentRow["module_keys"][number]));
  const panels = await Promise.all(modules.map((k) => MODULE_PANEL[k]()));
  // Shown for every Department, like the module panels above — projectsPanel
  // already handles zero projects gracefully (0 counts, "—" budget), so no
  // length check needed (2026-10-12, user's explicit request).
  panels.push(projectsPanel(projects));
  return panels;
}
