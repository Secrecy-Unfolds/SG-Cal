import Link from "next/link";
import { CalendarClock, FileCheck2, ReceiptText, ShoppingCart } from "lucide-react";
import PageHeader from "@/components/hud/PageHeader";
import StatTile from "@/components/hud/StatTile";
import type { SalesDashboardData, SalesOrderStatus } from "@/lib/sales";
import type { CrmDashboardFigures } from "@/lib/crmDashboard";
import type { CrmFollowUpRow } from "@/lib/crmActivities";
import CrmDashboardSection from "@/components/sales/CrmDashboardSection";
import type { CrmOfferAgenda } from "@/lib/crmProfileDisplay";
import type { PartnerDashboardFigures } from "@/lib/crmPartnersDisplay";
import { formatAmount } from "@/lib/moneyPrecision";

const STATUS_LABEL: Record<SalesOrderStatus, string> = {
  draft: "Draft",
  confirmed: "Confirmed",
  invoiced: "Invoiced",
  cancelled: "Cancelled",
};

const STATUS_ORDER: SalesOrderStatus[] = ["draft", "confirmed", "invoiced", "cancelled"];

// Formats one currency's total. Several currencies are listed on one line,
// never added together.
function moneyLines(entries: { currency: string; total: number }[]): string {
  if (entries.length === 0) return "—";
  return entries.map((e) => `${formatAmount(e.total, e.currency)} ${e.currency}`).join(" · ");
}

export default function SalesDashboardView({
  data,
  crm,
  agenda,
  partners,
}: {
  data: SalesDashboardData;
  crm: CrmDashboardFigures<CrmFollowUpRow>;
  // 0.5.120: what to offer and when.
  agenda: CrmOfferAgenda;
  // 0.5.124: the partners' commission.
  partners: PartnerDashboardFigures;
}) {
  const statusCount = (s: SalesOrderStatus) =>
    data.byStatus.filter((r) => r.status === s).reduce((sum, r) => sum + r.count, 0);
  const statusTotals = (s: SalesOrderStatus) =>
    data.byStatus.filter((r) => r.status === s).map((r) => ({ currency: r.currency, total: r.total }));

  const openTotals = [
    ...statusTotals("draft"),
    ...statusTotals("confirmed"),
  ];
  const openTotalsByCurrency = Object.values(
    openTotals.reduce<Record<string, { currency: string; total: number }>>((acc, e) => {
      acc[e.currency] = acc[e.currency]
        ? { currency: e.currency, total: acc[e.currency].total + e.total }
        : { currency: e.currency, total: e.total };
      return acc;
    }, {})
  );

  return (
    <div>
      <PageHeader label="SALES" title="Dashboard">
        <Link href="/sales" className="text-xs text-accent dark:text-blue-300 hover:underline shrink-0">
          ← Back to Sales
        </Link>
      </PageHeader>

      <CrmDashboardSection figures={crm} agenda={agenda} partners={partners} />

      <h2 className="text-xs font-semibold uppercase tracking-wider text-black/50 dark:text-white/50 mb-3">Sales orders</h2>
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-6">
        <StatTile
          icon={ShoppingCart}
          value={statusCount("draft") + statusCount("confirmed")}
          label={`Open orders · ${moneyLines(openTotalsByCurrency)}`}
        />
        <StatTile icon={CalendarClock} value={statusCount("confirmed")} label="Waiting to be invoiced" />
        <StatTile
          icon={ReceiptText}
          value={statusCount("invoiced")}
          label={`Invoiced · ${moneyLines(statusTotals("invoiced"))}`}
        />
        <StatTile
          icon={FileCheck2}
          value={data.thisMonth.reduce((sum, m) => sum + m.count, 0)}
          label={`This month · ${moneyLines(data.thisMonth.map((m) => ({ currency: m.currency, total: m.total })))}`}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section>
          <h2 className="text-sm font-semibold mb-2">By status</h2>
          <div className="rounded-2xl border border-black/5 dark:border-white/10 overflow-x-auto bg-white dark:bg-neutral-900">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-black/40 dark:text-white/40">
                <tr>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Orders</th>
                  <th className="px-4 py-3 text-right">Value</th>
                </tr>
              </thead>
              <tbody>
                {STATUS_ORDER.map((s) => (
                  <tr key={s} className="border-t border-black/5 dark:border-white/10">
                    <td className="px-4 py-3">{STATUS_LABEL[s]}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{statusCount(s)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{moneyLines(statusTotals(s))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section>
          <h2 className="text-sm font-semibold mb-2">Top customers (invoiced)</h2>
          <div className="rounded-2xl border border-black/5 dark:border-white/10 overflow-x-auto bg-white dark:bg-neutral-900">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-black/40 dark:text-white/40">
                <tr>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3 text-right">Orders</th>
                  <th className="px-4 py-3 text-right">Value</th>
                </tr>
              </thead>
              <tbody>
                {data.topCustomers.length === 0 && (
                  <tr>
                    <td colSpan={3} className="px-4 py-6 text-center text-black/50 dark:text-white/50">
                      No invoiced orders yet.
                    </td>
                  </tr>
                )}
                {data.topCustomers.map((c) => (
                  <tr key={`${c.customer_id}-${c.currency}`} className="border-t border-black/5 dark:border-white/10">
                    <td className="px-4 py-3">{c.customer_name}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{c.orders}</td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {formatAmount(c.total, c.currency)} {c.currency}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <section className="mt-6">
        <h2 className="text-sm font-semibold mb-2">Recent orders</h2>
        <div className="rounded-2xl border border-black/5 dark:border-white/10 overflow-x-auto bg-white dark:bg-neutral-900">
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-wide text-black/40 dark:text-white/40">
              <tr>
                <th className="px-4 py-3">Order</th>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {data.recentOrders.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-black/50 dark:text-white/50">
                    No sales orders yet.
                  </td>
                </tr>
              )}
              {data.recentOrders.map((o) => (
                <tr key={o.id} className="border-t border-black/5 dark:border-white/10">
                  <td className="px-4 py-3">
                    <Link href={`/sales/orders/${o.id}`} className="text-accent dark:text-blue-300 hover:underline">
                      {o.order_number}
                    </Link>
                  </td>
                  <td className="px-4 py-3">{o.customer_name}</td>
                  <td className="px-4 py-3">{o.order_date}</td>
                  <td className="px-4 py-3">{STATUS_LABEL[o.status]}</td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {formatAmount(o.total, o.currency)} {o.currency}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
