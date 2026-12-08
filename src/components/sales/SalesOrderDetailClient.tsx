"use client";

import { useState } from "react";
import Link from "next/link";
import { useAppRouter } from "@/components/useAppRouter";
import PageHeader from "@/components/hud/PageHeader";
import SalesOrderForm, { toRequestBody, type OrderFormValues } from "@/components/sales/SalesOrderForm";
import type { DepartmentOption } from "@/components/organization/DepartmentPicker";
import type { SalesOrderAction, SalesOrderItemRow, SalesOrderRow } from "@/lib/sales";
import { formatAmount } from "@/lib/moneyPrecision";

export default function SalesOrderDetailClient({
  order,
  items,
  customers,
  departments,
  isAdmin,
}: {
  order: SalesOrderRow;
  items: SalesOrderItemRow[];
  customers: { id: number; name: string }[];
  // Org-hierarchy dashboard redesign — feeds SalesOrderForm's Department
  // field; the order's own department_id is the initial value.
  departments: DepartmentOption[];
  isAdmin: boolean;
}) {
  const router = useAppRouter();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const total = items.reduce((sum, i) => sum + i.line_amount, 0);

  async function runAction(action: SalesOrderAction) {
    setError(null);
    setBusy(true);
    let res: Response;
    try {
      res = await fetch(`/api/sales/orders/${order.id}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
    } catch {
      setBusy(false);
      setError("Network error — check your connection and try again.");
      return;
    }
    setBusy(false);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error ?? "That didn't work.");
      return;
    }
    if (action === "cancel") router.refresh("Order cancelled", "neutral");
    else router.refresh(action === "confirm" ? "Order confirmed" : "Order invoiced");
  }

  async function saveDraft(values: OrderFormValues): Promise<string | null> {
    let res: Response;
    try {
      res = await fetch(`/api/sales/orders/${order.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(toRequestBody(values)),
      });
    } catch {
      return "Network error — check your connection and try again.";
    }
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      return data.error ?? "Could not save the order";
    }
    setEditing(false);
    router.refresh("Order saved");
    return null;
  }

  const canEdit = isAdmin && order.status === "draft";
  const buttonClass = "px-4 py-2 text-sm rounded-lg border border-black/10 dark:border-white/10 disabled:opacity-40";

  return (
    <div>
      <PageHeader label="SALES ORDER" title={order.order_number}>
        <Link href="/sales" className="text-xs text-accent dark:text-blue-300 hover:underline shrink-0">
          ← Back to Sales
        </Link>
      </PageHeader>

      <div className="rounded-2xl border border-black/5 dark:border-white/10 p-4 mb-6 bg-white dark:bg-neutral-900 grid grid-cols-2 sm:grid-cols-4 gap-4 text-sm">
        <div>
          <div className="text-xs uppercase tracking-wide text-black/40 dark:text-white/40">Customer</div>
          <div>{order.customer_name}</div>
        </div>
        <div>
          <div className="text-xs uppercase tracking-wide text-black/40 dark:text-white/40">Date</div>
          <div>{order.order_date}</div>
        </div>
        <div>
          <div className="text-xs uppercase tracking-wide text-black/40 dark:text-white/40">Status</div>
          <div className="capitalize">{order.status}</div>
        </div>
        <div>
          <div className="text-xs uppercase tracking-wide text-black/40 dark:text-white/40">Invoice</div>
          <div>{order.invoice_number ?? "—"}</div>
        </div>
      </div>

      {isAdmin && (
        <div className="flex flex-wrap gap-2 mb-6">
          {canEdit && !editing && (
            <button type="button" onClick={() => setEditing(true)} className={buttonClass}>
              Edit
            </button>
          )}
          {order.status === "draft" && (
            <button type="button" disabled={busy} onClick={() => runAction("confirm")} className={buttonClass}>
              Confirm order
            </button>
          )}
          {order.status === "confirmed" && (
            <button
              type="button"
              disabled={busy}
              onClick={() => runAction("invoice")}
              className="px-4 py-2 text-sm rounded-lg bg-accent text-ink font-semibold disabled:opacity-40"
            >
              Create invoice
            </button>
          )}
          {(order.status === "draft" || order.status === "confirmed") && (
            <button type="button" disabled={busy} onClick={() => runAction("cancel")} className={`${buttonClass} text-red-600 dark:text-red-400`}>
              Cancel order
            </button>
          )}
        </div>
      )}

      {error && <p className="text-sm text-red-600 dark:text-red-400 mb-4">{error}</p>}

      {editing ? (
        <div className="rounded-2xl border border-black/5 dark:border-white/10 bg-white dark:bg-neutral-900 p-5">
          <SalesOrderForm
            customers={customers}
            departments={departments}
            initial={{
              customerId: String(order.customer_id),
              currency: order.currency,
              orderDate: order.order_date,
              notes: order.notes,
              lines: items.map((i) => ({
                description: i.description,
                quantity: String(i.quantity),
                unitPrice: String(i.unit_price),
              })),
              departmentId: order.department_id ? String(order.department_id) : "",
            }}
            submitLabel="Save changes"
            onSubmit={saveDraft}
            onCancel={() => setEditing(false)}
          />
        </div>
      ) : (
        <div className="rounded-2xl border border-black/5 dark:border-white/10 overflow-x-auto bg-white dark:bg-neutral-900">
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-wide text-black/40 dark:text-white/40">
              <tr>
                <th className="px-4 py-3">Description</th>
                <th className="px-4 py-3 text-right">Qty</th>
                <th className="px-4 py-3 text-right">Unit price</th>
                <th className="px-4 py-3 text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.id} className="border-t border-black/5 dark:border-white/10">
                  <td className="px-4 py-3">{i.description}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{i.quantity}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatAmount(i.unit_price, order.currency)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatAmount(i.line_amount, order.currency)}</td>
                </tr>
              ))}
              <tr className="border-t border-black/10 dark:border-white/20 font-semibold">
                <td className="px-4 py-3" colSpan={3}>
                  Total ({order.currency})
                </td>
                <td className="px-4 py-3 text-right tabular-nums">{formatAmount(total, order.currency)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {order.notes && !editing && (
        <p className="mt-4 text-sm text-black/60 dark:text-white/60">{order.notes}</p>
      )}
    </div>
  );
}
