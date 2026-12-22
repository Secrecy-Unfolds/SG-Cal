"use client";

import { useState } from "react";
import Link from "next/link";
import { useAppRouter } from "@/components/useAppRouter";
import PageHeader from "@/components/hud/PageHeader";
import SalesOrderForm, { EMPTY_LINE, todayIso, toRequestBody, type OrderFormValues } from "@/components/sales/SalesOrderForm";
import type { DepartmentOption } from "@/components/organization/DepartmentPicker";
import type { SalesOrderRow, SalesOrderStatus } from "@/lib/sales";
import { useUrlTab } from "@/components/useUrlTab";
import { SALES_TABS } from "@/lib/moduleTabs";
import { useSaveKey } from "@/components/useSaveKey";
import { formatAmount } from "@/lib/moneyPrecision";
import CrmAccountsList from "@/components/sales/CrmAccountsList";
import CrmPipelineClient from "@/components/sales/CrmPipelineClient";
import CrmFollowUpsList from "@/components/sales/CrmFollowUpsList";
import CrmEventsList from "@/components/sales/CrmEventsList";
import CrmPartnersClient from "@/components/sales/CrmPartnersClient";
import type { CrmCommissionRow, CrmPartnerListRow } from "@/lib/crmPartners";
import type { CrmEventWithResults } from "@/lib/crmEvents";
import type { CrmFollowUpRow } from "@/lib/crmActivities";
import type { CrmAccountRow, CrmOpportunityRow, CrmOwnerOption } from "@/lib/crm";
import type { CrmStatus } from "@/lib/crmDisplay";
import type { PaginatedResult } from "@/lib/pagination";

const TAB_KEYS = SALES_TABS.map((t) => t.key);

export type CustomerOption = { id: number; name: string; contact: string; email: string };

const STATUS_LABEL: Record<SalesOrderStatus, string> = {
  draft: "Draft",
  confirmed: "Confirmed",
  invoiced: "Invoiced",
  cancelled: "Cancelled",
};

const STATUS_CLASS: Record<SalesOrderStatus, string> = {
  draft: "bg-black/5 dark:bg-white/10 text-black/70 dark:text-white/70",
  confirmed: "bg-blue-500/15 text-blue-700 dark:text-blue-300",
  invoiced: "bg-green-500/15 text-green-700 dark:text-green-300",
  cancelled: "bg-red-500/15 text-red-700 dark:text-red-300",
};

const EMPTY_VALUES: OrderFormValues = {
  customerId: "",
  currency: "OMR",
  orderDate: todayIso(),
  notes: "",
  lines: [{ ...EMPTY_LINE }],
  departmentId: "",
};

export default function SalesClient({
  orders,
  total,
  customers,
  departments,
  myDepartmentId,
  isAdmin,
  crmAccounts,
  crmCounts,
  owners,
  canEditCrm,
  myId,
  opportunities,
  followUps,
  events,
  partners,
  commissions,
  canApproveCrm,
  today,
}: {
  orders: SalesOrderRow[];
  total: number;
  customers: CustomerOption[];
  // Org-hierarchy dashboard redesign — feeds SalesOrderForm's new
  // Department field; myDepartmentId pre-selects the creating user's own
  // department when they have one.
  departments: DepartmentOption[];
  myDepartmentId: number | null;
  isAdmin: boolean;
  // 0.5.113: Customer Relations' Customers tab.
  crmAccounts: PaginatedResult<CrmAccountRow>;
  crmCounts: Partial<Record<CrmStatus, number>>;
  owners: CrmOwnerOption[];
  canEditCrm: boolean;
  myId: number;
  // 0.5.114: the Pipeline tab.
  opportunities: CrmOpportunityRow[];
  // 0.5.115: the Follow-ups tab, and Muscat's today ("YYYY-MM-DD").
  followUps: CrmFollowUpRow[];
  // 0.5.121: the Events tab.
  events: CrmEventWithResults[];
  // 0.5.124: the Partners tab; Approve on Sales approves commissions.
  partners: CrmPartnerListRow[];
  commissions: CrmCommissionRow[];
  canApproveCrm: boolean;
  today: string;
}) {
  const router = useAppRouter();
  const tab = useUrlTab(TAB_KEYS, "orders");
  const saveKey = useSaveKey();
  const [creating, setCreating] = useState(false);

  async function createOrder(values: OrderFormValues): Promise<string | null> {
    let res: Response;
    try {
      res = await saveKey.post("/api/sales/orders", toRequestBody(values));
    } catch {
      return "Network error — check your connection and try again.";
    }
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      return data.error ?? "Could not create the order";
    }
    // Open the new order straight away, so the list isn't left showing stale rows.
    const { id } = await res.json();
    setCreating(false);
    router.push(`/sales/orders/${id}`, "Order created");
    return null;
  }

  if (tab === "partners") {
    return <CrmPartnersClient partners={partners} commissions={commissions} today={today} canEdit={canEditCrm} canApprove={canApproveCrm} />;
  }
  if (tab === "events") {
    return <CrmEventsList events={events} staff={owners} today={today} canEdit={canEditCrm} myId={myId} />;
  }
  if (tab === "followups") {
    return <CrmFollowUpsList followUps={followUps} today={today} canEdit={canEditCrm} myId={myId} />;
  }
  if (tab === "pipeline") {
    return (
      <CrmPipelineClient
        opportunities={opportunities}
        customers={customers.map((c) => ({ id: c.id, name: c.name }))}
        owners={owners}
        canEdit={canEditCrm}
        myId={myId}
      />
    );
  }
  if (tab === "customers") {
    return <CrmAccountsList initial={crmAccounts} counts={crmCounts} owners={owners} canEdit={canEditCrm} myId={myId} />;
  }

  return (
    <div>
      <PageHeader label="SALES" title={`Sales Orders (${total})`}>
        <Link href="/sales/dashboard" className="text-xs text-accent dark:text-blue-300 hover:underline shrink-0">
          Dashboard →
        </Link>
        {isAdmin && tab === "orders" && !creating && (
          <button
            type="button"
            onClick={() => {
              // A new form is a new order: don't carry over the key of one
              // that was cancelled after an unclear save.
              saveKey.reset();
              setCreating(true);
            }}
            className="px-4 py-2 text-sm rounded-lg bg-accent text-ink font-semibold shrink-0"
          >
            New sales order
          </button>
        )}
      </PageHeader>

      {tab === "orders" && creating && (
        <div className="rounded-2xl border border-black/5 dark:border-white/10 bg-white dark:bg-neutral-900 p-5 mb-6">
          <h2 className="text-sm font-semibold mb-4">New sales order</h2>
          {customers.length === 0 ? (
            <p className="text-sm text-black/60 dark:text-white/60">
              Add a customer first (Sales → Customers).
            </p>
          ) : (
            <SalesOrderForm
              customers={customers}
              departments={departments}
              initial={{ ...EMPTY_VALUES, departmentId: myDepartmentId ? String(myDepartmentId) : "" }}
              submitLabel="Create order"
              onSubmit={createOrder}
              onCancel={() => setCreating(false)}
            />
          )}
        </div>
      )}

      {tab === "orders" && (
        <div className="rounded-2xl border border-black/5 dark:border-white/10 overflow-x-auto bg-white dark:bg-neutral-900">
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-wide text-black/40 dark:text-white/40">
              <tr>
                <th className="px-4 py-3">Order</th>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Invoice</th>
                <th className="px-4 py-3 text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {orders.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-black/50 dark:text-white/50">
                    No sales orders yet.
                  </td>
                </tr>
              )}
              {orders.map((o) => (
                <tr key={o.id} className="border-t border-black/5 dark:border-white/10">
                  <td className="px-4 py-3">
                    <Link href={`/sales/orders/${o.id}`} className="text-accent dark:text-blue-300 hover:underline">
                      {o.order_number}
                    </Link>
                  </td>
                  <td className="px-4 py-3">{o.customer_name}</td>
                  <td className="px-4 py-3">{o.order_date}</td>
                  <td className="px-4 py-3">
                    <span className={`px-2 py-0.5 rounded-full text-xs ${STATUS_CLASS[o.status]}`}>
                      {STATUS_LABEL[o.status]}
                    </span>
                  </td>
                  <td className="px-4 py-3">{o.invoice_number ?? "—"}</td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {formatAmount(o.total, o.currency)} {o.currency}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

    </div>
  );
}
