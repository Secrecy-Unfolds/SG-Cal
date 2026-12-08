import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import ApprovalsBanner from "@/components/approvals/ApprovalsBanner";
import { listUsers } from "@/lib/users";
import { listDepartments } from "@/lib/org";
import { listPurchaseOrders } from "@/lib/purchaseOrders";
import { listInventoryItems } from "@/lib/inventory";
import { listTransactions } from "@/lib/accounting";
import { listAllAttendance, listAllLeaveRequests } from "@/lib/hr";
import { loadOrgSnapshot } from "@/lib/orgHierarchy";
import { canViewDashboard, dashboardViewer } from "@/lib/dashboardAccess";
import NotAvailable from "@/components/hud/NotAvailable";
import { getSalesDashboard } from "@/lib/sales";
import { getCurrentKpiCompletionStats } from "@/lib/kpi";
import { getCurrentDisciplineCompletionStats } from "@/lib/disciplineKpi";
import { monthlyCounts } from "@/lib/departmentDashboards";
import { getBaseCurrency } from "@/lib/settings";
import { getExchangeRateSnapshot } from "@/lib/exchangeRates";
import { sumBlendedByDate } from "@/lib/currencyDisplay";
import { toMuscatDateInput } from "@/lib/time";
import { CHIEF_OFFICERS } from "@/lib/orgDisplay";
import CeoOverviewView, { type CeoOverviewData } from "@/components/ceo/CeoOverviewView";

// The company-wide overview for the CEO: the structure by chief officer, plus
// the headline figures from Procurement, Inventory, Sales, Accounting and HR.
// The CEO and the Super Admin only (lib/dashboardAccess.ts) — anyone else
// gets the "Not available" page.
// Money is shown per currency; the blended figure appears only when more
// than one currency is in use, and uses the same exchange rates as the main
// dashboard.
export default async function CeoOverviewPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!canViewDashboard(await loadOrgSnapshot(), dashboardViewer(session), { kind: "ceo" })) return <NotAvailable />;

  const todayKey = toMuscatDateInput(new Date());
  const [
    departments,
    users,
    purchaseOrders,
    inventoryItems,
    transactions,
    allLeave,
    allAttendance,
    sales,
    baseCurrency,
    rates,
    goalStats,
    disciplineStats,
    transactionsChart,
    purchaseOrdersChart,
    salesOrdersChart,
  ] = await Promise.all([
    listDepartments(),
    listUsers(),
    listPurchaseOrders(),
    listInventoryItems(),
    listTransactions(),
    listAllLeaveRequests(),
    listAllAttendance(),
    getSalesDashboard(),
    getBaseCurrency(),
    getExchangeRateSnapshot(),
    getCurrentKpiCompletionStats(),
    getCurrentDisciplineCompletionStats(),
    // Company-wide (no departmentIds) — counts, not summed amounts, so a
    // chart never silently blends currencies together (same rule the
    // Department/Director/Chief Officer tiers' charts follow).
    monthlyCounts("accounting_transactions", "date"),
    monthlyCounts("purchase_orders", "order_date"),
    monthlyCounts("sales_orders", "order_date"),
  ]);

  const checkedInToday = new Set(allAttendance.filter((a) => a.work_date === todayKey).map((a) => a.user_id)).size;

  const inventoryByCurrency = new Map<string, number>();
  for (const item of inventoryItems) {
    const value = parseFloat(item.current_value ?? item.purchase_cost ?? "0");
    if (!Number.isFinite(value)) continue;
    inventoryByCurrency.set(item.currency, (inventoryByCurrency.get(item.currency) ?? 0) + value);
  }

  const ledgerByCurrency = new Map<string, { income: number; expense: number }>();
  for (const t of transactions) {
    if (t.status !== "approved") continue; // pending/rejected expenses don't count yet
    const entry = ledgerByCurrency.get(t.currency) ?? { income: 0, expense: 0 };
    entry[t.type] += parseFloat(t.amount);
    ledgerByCurrency.set(t.currency, entry);
  }

  const blendedInventory =
    inventoryByCurrency.size > 1
      ? sumBlendedByDate(
          Array.from(inventoryByCurrency, ([currency, amount]) => ({ currency, amount, date: todayKey })),
          baseCurrency,
          rates
        )
      : null;
  const blendedLedger =
    ledgerByCurrency.size > 1
      ? sumBlendedByDate(
          transactions
            .filter((t) => t.status === "approved")
            .map((t) => ({
              currency: t.currency,
              amount: t.type === "income" ? parseFloat(t.amount) : -parseFloat(t.amount),
              date: t.date,
            })),
          baseCurrency,
          rates
        )
      : null;

  const data: CeoOverviewData = {
    headcount: users.length,
    departmentCount: departments.length,
    peopleInDepartments: departments.reduce((sum, d) => sum + d.member_count, 0),
    checkedInToday,
    openPurchaseOrders: purchaseOrders.filter((po) => po.status === "ordered" || po.status === "in_transit").length,
    pendingLeave: allLeave.filter((r) => r.status === "pending").length,
    chiefs: CHIEF_OFFICERS.map((c) => {
      const under = departments.filter((d) => d.chief_officer === c.title);
      return {
        title: c.title,
        slug: c.slug,
        departments: under.length,
        directors: new Set(under.map((d) => d.director_position).filter((p): p is string => p !== null)).size,
        people: under.reduce((sum, d) => sum + d.member_count, 0),
      };
    }),
    sales,
    inventory: Array.from(inventoryByCurrency, ([currency, value]) => ({ currency, value })),
    inventoryBlended: blendedInventory ? { total: blendedInventory.total } : null,
    ledger: Array.from(ledgerByCurrency, ([currency, { income, expense }]) => ({ currency, income, expense })),
    ledgerBlendedNet: blendedLedger ? { total: blendedLedger.total } : null,
    baseCurrency,
    goalStats,
    disciplineStats,
    transactionsChart,
    purchaseOrdersChart,
    salesOrdersChart,
  };

  // 0.5.88 (F6): the CEO lands here, not the home page, so the approvals
  // waiting for them show here too.
  return (
    <>
      <ApprovalsBanner session={session} />
      <CeoOverviewView data={data} />
    </>
  );
}
