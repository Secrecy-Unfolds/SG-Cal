"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import PageHeader from "@/components/hud/PageHeader";
import SalesOrderForm, { EMPTY_LINE, todayIso, toRequestBody, type OrderFormValues } from "@/components/sales/SalesOrderForm";
import type { DepartmentOption } from "@/components/organization/DepartmentPicker";
import type { SalesOrderRow, SalesOrderStatus } from "@/lib/sales";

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
}) {
  const router = useRouter();
  const [tab, setTab] = useState<"orders" | "customers">("orders");
  const [creating, setCreating] = useState(false);

  async function createOrder(values: OrderFormValues): Promise<string | null> {
    const res = await fetch("/api/sales/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(toRequestBody(values)),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      return data.error ?? "Could not create the order";
    }
    // Open the new order straight away, so the list isn't left showing stale rows.
    const { id } = await res.json();
    setCreating(false);
    router.push(`/sales/orders/${id}`);
    return null;
  }

  return (
    <div>
      <PageHeader label="SALES" title="Sales">
        <Link href="/sales/dashboard" className="text-xs text-accent dark:text-blue-300 hover:underline shrink-0">
          Dashboard →
        </Link>
        {isAdmin && tab === "orders" && !creating && (
          <button
            type="button"
            onClick={() => setCreating(true)}
            className="px-4 py-2 text-sm rounded-lg bg-accent text-ink font-semibold shrink-0"
          >
            New sales order
          </button>
        )}
      </PageHeader>

      <div className="flex gap-2 mb-4">
        {(["orders", "customers"] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`px-3 py-1.5 text-xs uppercase tracking-wide rounded-lg border ${
              tab === t ? "border-accent text-accent" : "border-black/10 dark:border-white/10 text-black/60 dark:text-white/60"
            }`}
          >
            {t === "orders" ? `Sales orders (${total})` : `Customers (${customers.length})`}
          </button>
        ))}
      </div>

      {tab === "orders" && creating && (
        <div className="rounded-2xl border border-black/5 dark:border-white/10 bg-white dark:bg-neutral-900 p-5 mb-6">
          <h2 className="text-sm font-semibold mb-4">New sales order</h2>
          {customers.length === 0 ? (
            <p className="text-sm text-black/60 dark:text-white/60">
              Add a customer first. Customers are maintained in Accounting.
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
                    {o.total.toFixed(2)} {o.currency}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === "customers" && (
        <div className="rounded-2xl border border-black/5 dark:border-white/10 overflow-x-auto bg-white dark:bg-neutral-900">
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-wide text-black/40 dark:text-white/40">
              <tr>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Contact</th>
                <th className="px-4 py-3">Email</th>
              </tr>
            </thead>
            <tbody>
              {customers.length === 0 && (
                <tr>
                  <td colSpan={3} className="px-4 py-6 text-center text-black/50 dark:text-white/50">
                    No customers yet. Customers are maintained in Accounting.
                  </td>
                </tr>
              )}
              {customers.map((c) => (
                <tr key={c.id} className="border-t border-black/5 dark:border-white/10">
                  <td className="px-4 py-3">{c.name}</td>
                  <td className="px-4 py-3 text-black/60 dark:text-white/60">{c.contact || "—"}</td>
                  <td className="px-4 py-3 text-black/60 dark:text-white/60">{c.email || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
