import Link from "next/link";
import { Boxes, Building2, CalendarCheck, Package, ShoppingCart, Target, UserCheck, Users, Wallet } from "lucide-react";
import PageHeader from "@/components/hud/PageHeader";
import StatTile from "@/components/hud/StatTile";
import SectionLabel from "@/components/hud/SectionLabel";
import PanelChart, { type ChartPoint } from "@/components/hud/PanelChart";
import { formatMoney } from "@/lib/procurementDisplay";
import type { SalesDashboardData } from "@/lib/sales";
import type { KpiCompletionStats } from "@/lib/kpi";
import type { DisciplineCompletionStats } from "@/lib/disciplineKpi";

export type CeoOverviewData = {
  headcount: number;
  departmentCount: number;
  peopleInDepartments: number;
  checkedInToday: number;
  openPurchaseOrders: number;
  pendingLeave: number;
  chiefs: { title: string; slug: string; departments: number; directors: number; people: number }[];
  sales: SalesDashboardData;
  inventory: { currency: string; value: number }[];
  inventoryBlended: { total: number } | null;
  ledger: { currency: string; income: number; expense: number }[];
  ledgerBlendedNet: { total: number } | null;
  baseCurrency: string;
  // Phase 5 of the Goal-Based KPI system — null if no Goals review period
  // has ever been opened. Shown separately from disciplineStats below:
  // the two completion rates mean different things (goal rows an explicit
  // manager action creates vs. every employee's full rated-dimension
  // matrix) and merging them into one number would misrepresent both.
  goalStats: KpiCompletionStats | null;
  // Employee Productivity & Discipline KPIs, Phase 1 — null if no
  // Discipline period has ever been opened.
  disciplineStats: DisciplineCompletionStats | null;
  // Org-hierarchy dashboard redesign — company-wide monthly record counts
  // (not summed amounts, so a currency never gets silently blended into
  // this chart — see departmentDashboards.ts's monthlyCounts).
  transactionsChart: ChartPoint[];
  purchaseOrdersChart: ChartPoint[];
  salesOrdersChart: ChartPoint[];
};

// Sum of one status's value across currencies, shown per currency on its own
// line (never added together without a blended figure).
function salesValueLines(data: SalesDashboardData, statuses: string[]): string {
  const byCurrency = new Map<string, number>();
  for (const row of data.byStatus) {
    if (!statuses.includes(row.status)) continue;
    byCurrency.set(row.currency, (byCurrency.get(row.currency) ?? 0) + row.total);
  }
  if (byCurrency.size === 0) return "—";
  return Array.from(byCurrency, ([c, v]) => formatMoney(v, c)).join(" · ");
}

export default function CeoOverviewView({ data }: { data: CeoOverviewData }) {
  const salesOpenCount = data.sales.byStatus
    .filter((r) => r.status === "draft" || r.status === "confirmed")
    .reduce((sum, r) => sum + r.count, 0);
  const salesInvoicedCount = data.sales.byStatus
    .filter((r) => r.status === "invoiced")
    .reduce((sum, r) => sum + r.count, 0);
  const chiefChart: ChartPoint[] = data.chiefs.map((c) => ({ label: c.title, value: c.people }));

  return (
    <div>
      <PageHeader label="EXECUTIVE" title="CEO overview" />

      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3 mb-8">
        <StatTile icon={Users} value={data.headcount} label="Accounts" />
        <StatTile icon={Building2} value={data.departmentCount} label="Departments" />
        <StatTile icon={Users} value={data.peopleInDepartments} label="People in departments" />
        <StatTile icon={UserCheck} value={`${data.checkedInToday} / ${data.headcount}`} label="Checked in today" />
        <StatTile icon={CalendarCheck} value={data.pendingLeave} label="Leave requests pending" />
        <StatTile icon={Package} value={data.openPurchaseOrders} label="Open purchase orders" />
      </div>

      <SectionLabel>Chief officers</SectionLabel>
      {chiefChart.some((c) => c.value > 0) && (
        <div className="rounded-2xl border border-black/5 dark:border-white/10 p-4 mb-3 bg-white dark:bg-neutral-900">
          <PanelChart type="bar" points={chiefChart} valueLabel="people" />
        </div>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 mb-8">
        {data.chiefs.map((c) => (
          <Link
            key={c.slug}
            href={`/chief-officers/${c.slug}`}
            className="rounded-2xl border border-black/5 dark:border-white/10 p-4 bg-white dark:bg-neutral-900 hover:bg-black/[0.02] dark:hover:bg-white/5"
          >
            <div className="text-sm font-semibold text-accent dark:text-blue-300">{c.title}</div>
            <div className="mt-2 grid grid-cols-3 gap-2 text-xs text-black/60 dark:text-white/60">
              <div>
                <div className="text-lg font-semibold text-black dark:text-white">{c.directors}</div>
                Directors
              </div>
              <div>
                <div className="text-lg font-semibold text-black dark:text-white">{c.departments}</div>
                Departments
              </div>
              <div>
                <div className="text-lg font-semibold text-black dark:text-white">{c.people}</div>
                People
              </div>
            </div>
          </Link>
        ))}
      </div>

      <SectionLabel>Sales</SectionLabel>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-8">
        <StatTile icon={ShoppingCart} value={salesOpenCount} label={`Open orders · ${salesValueLines(data.sales, ["draft", "confirmed"])}`} />
        <StatTile icon={ShoppingCart} value={salesInvoicedCount} label={`Invoiced · ${salesValueLines(data.sales, ["invoiced"])}`} />
      </div>

      <SectionLabel>Accounting</SectionLabel>
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 mb-8">
        {data.ledger.length === 0 && (
          <StatTile icon={Wallet} value="—" label="No approved transactions yet" />
        )}
        {data.ledger.map((l) => (
          <StatTile
            key={l.currency}
            icon={Wallet}
            value={formatMoney(l.income - l.expense, l.currency)}
            label={`Net (${l.currency}) · in ${formatMoney(l.income, l.currency)} · out ${formatMoney(l.expense, l.currency)}`}
          />
        ))}
        {data.ledgerBlendedNet && (
          <StatTile icon={Wallet} value={formatMoney(data.ledgerBlendedNet.total, data.baseCurrency)} label="Net (blended)" />
        )}
      </div>

      <SectionLabel>Inventory</SectionLabel>
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 mb-8">
        {data.inventory.length === 0 && <StatTile icon={Boxes} value="—" label="No inventory items yet" />}
        {data.inventory.map((i) => (
          <StatTile key={i.currency} icon={Boxes} value={formatMoney(i.value, i.currency)} label={`Inventory value (${i.currency})`} />
        ))}
        {data.inventoryBlended && (
          <StatTile icon={Boxes} value={formatMoney(data.inventoryBlended.total, data.baseCurrency)} label="Inventory value (blended)" />
        )}
      </div>

      <SectionLabel>KPIs</SectionLabel>
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 mb-8">
        {data.goalStats ? (
          <>
            <StatTile
              icon={Target}
              value={`${data.goalStats.completionRate}%`}
              label={`Goals scored (${data.goalStats.period.name}) · ${data.goalStats.scored}/${data.goalStats.total}`}
            />
            <StatTile
              icon={Target}
              value={data.goalStats.averageScore === null ? "—" : `${data.goalStats.averageScore.toFixed(1)}/5`}
              label="Average goal score"
            />
          </>
        ) : (
          <StatTile icon={Target} value="—" label="No Goals period opened yet" />
        )}
        {data.disciplineStats ? (
          <>
            <StatTile
              icon={Target}
              value={`${data.disciplineStats.completionRate}%`}
              label={`Discipline scored (${data.disciplineStats.period.name}) · ${data.disciplineStats.scored}/${data.disciplineStats.total}`}
            />
            <StatTile
              icon={Target}
              value={data.disciplineStats.averageScore === null ? "—" : `${data.disciplineStats.averageScore.toFixed(1)}/5`}
              label="Average discipline score"
            />
          </>
        ) : (
          <StatTile icon={Target} value="—" label="No Discipline period opened yet" />
        )}
        <Link
          href="/kpis"
          className="rounded-2xl border border-black/5 dark:border-white/10 p-4 bg-white dark:bg-neutral-900 hover:bg-black/[0.02] dark:hover:bg-white/5 flex items-center justify-center text-sm font-semibold text-accent dark:text-blue-300"
        >
          Open KPIs →
        </Link>
      </div>

      <SectionLabel>Trends (last 6 months, company-wide)</SectionLabel>
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 mb-8">
        <div className="rounded-2xl border border-black/5 dark:border-white/10 p-4 bg-white dark:bg-neutral-900">
          <div className="text-sm font-semibold">Transactions</div>
          <PanelChart type="line" points={data.transactionsChart} valueLabel="transactions" />
        </div>
        <div className="rounded-2xl border border-black/5 dark:border-white/10 p-4 bg-white dark:bg-neutral-900">
          <div className="text-sm font-semibold">Purchase orders</div>
          <PanelChart type="bar" points={data.purchaseOrdersChart} valueLabel="POs" />
        </div>
        <div className="rounded-2xl border border-black/5 dark:border-white/10 p-4 bg-white dark:bg-neutral-900">
          <div className="text-sm font-semibold">Sales orders</div>
          <PanelChart type="bar" points={data.salesOrdersChart} valueLabel="orders" />
        </div>
      </div>
    </div>
  );
}
