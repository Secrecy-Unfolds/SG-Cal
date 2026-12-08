"use client";

import { todayMuscat } from "@/lib/time";
import { useCallback, useState } from "react";
import { useAppRouter } from "@/components/useAppRouter";
import Link from "next/link";
import type { PurchaseOrderRow } from "@/lib/purchaseOrders";
import { PO_STATUSES, PO_STATUS_BADGE_CLASS, PO_STATUS_LABELS, type POStatus } from "@/lib/purchaseOrdersDisplay";
import { computeCapitalNeeded, formatDateOnly, formatMoney } from "@/lib/procurementDisplay";
import { HudFrame } from "@/components/hud/HudFrame";
import DeliveryDetailsModal from "@/components/procurement/DeliveryDetailsModal";
import ConfirmModal from "@/components/ConfirmModal";
import { PaginationControls, useServerPagination } from "@/components/Pagination";
import type { PaginatedResult } from "@/lib/pagination";
import { AnimatePresence } from "motion/react";

function firstOfMonth(): string {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10);
}

export default function PurchaseOrdersListClient({
  initial,
  isAdmin,
}: {
  initial: PaginatedResult<PurchaseOrderRow>;
  isAdmin: boolean;
}) {
  const router = useAppRouter();
  const [updatingId, setUpdatingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editingDelivery, setEditingDelivery] = useState<PurchaseOrderRow | null>(null);
  const [reportStart, setReportStart] = useState(firstOfMonth());
  const [reportEnd, setReportEnd] = useState(todayMuscat());

  const fetchPage = useCallback(async (page: number, pageSize: number) => {
    const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    const res = await fetch(`/api/purchase-orders?${params}`);
    if (!res.ok) throw new Error("fetch failed");
    const data = await res.json();
    return { rows: data.orders as PurchaseOrderRow[], total: data.total as number };
  }, []);

  const {
    pageItems,
    page,
    setPage,
    totalPages,
    totalCount,
    loading,
    error: fetchError,
  } = useServerPagination(initial, fetchPage);

  // Returns the error message (or null on success) so the Cancel confirm can
  // show it inside itself; a plain dropdown change shows it on the page.
  async function changeStatus(id: number, status: POStatus): Promise<string | null> {
    setUpdatingId(id);
    setError(null);
    try {
      const res = await fetch(`/api/purchase-orders/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return data.error ?? "Failed to update status";
      router.refresh(`Purchase order marked ${PO_STATUS_LABELS[status].toLowerCase()}`);
      return null;
    } catch {
      return "Network error — check your connection and try again.";
    } finally {
      setUpdatingId(null);
    }
  }

  // "Cancelled" is final since 0.4.55 — picking it from the dropdown asks
  // first instead of applying straight away.
  const [cancelling, setCancelling] = useState<PurchaseOrderRow | null>(null);
  const [cancelError, setCancelError] = useState<string | null>(null);

  async function onStatusPicked(po: PurchaseOrderRow, status: POStatus) {
    if (status === "cancelled") {
      setCancelError(null);
      setCancelling(po);
      return;
    }
    setError(await changeStatus(po.id, status));
  }

  async function confirmCancel() {
    if (!cancelling) return;
    const err = await changeStatus(cancelling.id, "cancelled");
    if (err) setCancelError(err);
    else setCancelling(null);
  }

  return (
    <div>
      <HudFrame
        corners="all"
        className="bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-2xl p-4 mb-4 flex flex-wrap items-end gap-3"
      >
        <div className="space-y-1">
          <label className="text-xs font-medium text-black/50 dark:text-white/50">From</label>
          <input
            type="date"
            value={reportStart}
            onChange={(e) => setReportStart(e.target.value)}
            className="rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-2 py-1.5 text-xs [color-scheme:light] dark:[color-scheme:dark]"
          />
        </div>
        <div className="space-y-1">
          <label className="text-xs font-medium text-black/50 dark:text-white/50">To</label>
          <input
            type="date"
            value={reportEnd}
            onChange={(e) => setReportEnd(e.target.value)}
            className="rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-2 py-1.5 text-xs [color-scheme:light] dark:[color-scheme:dark]"
          />
        </div>
        <a
          href={`/api/procurement/reports/pdf?periodStart=${reportStart}&periodEnd=${reportEnd}`}
          target="_blank"
          rel="noreferrer"
          className="text-xs text-accent hover:underline"
        >
          Download procurement report (PDF)
        </a>
      </HudFrame>

      {error && <p className="text-sm text-red-600 dark:text-red-400 mb-3">{error}</p>}
      {fetchError && <p className="text-sm text-red-600 dark:text-red-400 mb-3">{fetchError}</p>}

      {totalCount === 0 ? (
        <p className="text-sm text-black/50 dark:text-white/50">
          No purchase orders yet — send a Planning product to Procurement from its detail page.
        </p>
      ) : (
      <div className="space-y-2">
        {pageItems.map((po) => (
          <HudFrame
            key={po.id}
            corners="tl-br"
            className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl p-4"
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2 mb-1">
                <Link href={`/purchase-orders/${po.id}`} className="min-w-0 truncate text-sm font-medium hover:underline">
                  {po.product_name} <span className="text-black/40 dark:text-white/40">#{po.id}</span>
                </Link>
                <span
                  className={`shrink-0 inline-block text-[10px] font-semibold uppercase tracking-wide rounded-full px-2 py-0.5 ${PO_STATUS_BADGE_CLASS[po.status]}`}
                >
                  {PO_STATUS_LABELS[po.status]}
                </span>
              </div>
              <div className="text-xs text-black/50 dark:text-white/50 truncate">
                Vendor: {po.vendor_name} · Ordered {formatDateOnly(po.order_date)}
              </div>
              <div className="text-xs text-black/40 dark:text-white/40 mt-0.5">
                {po.quantity} {po.quantity_unit} ·{" "}
                {formatMoney(
                  computeCapitalNeeded({
                    unitPrice: po.unit_price,
                    quantityNeeded: po.quantity,
                    shippingCost: po.shipping_cost,
                    customsCost: po.customs_cost,
                  }),
                  po.currency
                )}
              </div>
              <div className="text-xs text-black/40 dark:text-white/40 mt-0.5 truncate">
                {po.expected_arrival ? `Expected ${formatDateOnly(po.expected_arrival)}` : "No expected arrival set"}
                {po.carrier ? ` · ${po.carrier}` : ""}
                {po.tracking_reference ? ` · ${po.tracking_reference}` : ""}
                {po.quantity_received !== null && po.quantity_received < po.quantity && (
                  <span className="text-amber-600 dark:text-amber-400">
                    {" "}
                    · Partial: {po.quantity_received}/{po.quantity} received
                  </span>
                )}
              </div>
            </div>
            <div className="shrink-0 flex flex-col items-end gap-2">
              {po.status === "closed" ? (
                <span className="text-xs text-black/40 dark:text-white/40">Closed — no further edits</span>
              ) : isAdmin ? (
                <>
                  {/* Cancelled is final for its status (0.4.55) — the
                      route refuses moving it; GRN/invoices stay open. */}
                  {po.status === "cancelled" ? (
                    <span className="text-xs text-black/40 dark:text-white/40">Cancelled — status is final</span>
                  ) : (
                    <select
                      value={po.status}
                      disabled={updatingId === po.id}
                      onChange={(e) => onStatusPicked(po, e.target.value as POStatus)}
                      className="rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-2 py-1.5 text-xs [color-scheme:light] dark:[color-scheme:dark]"
                    >
                      {PO_STATUSES.map((s) => (
                        <option
                          key={s}
                          className="bg-white text-ink dark:bg-neutral-900 dark:text-neutral-100"
                          value={s}
                        >
                          {PO_STATUS_LABELS[s]}
                        </option>
                      ))}
                    </select>
                  )}
                  <button
                    type="button"
                    onClick={() => setEditingDelivery(po)}
                    className="text-xs text-accent hover:underline"
                  >
                    Delivery details
                  </button>
                </>
              ) : (
                <span className="text-xs text-black/40 dark:text-white/40">{PO_STATUS_LABELS[po.status]}</span>
              )}
              <Link href={`/purchase-orders/${po.id}`} className="text-xs text-accent hover:underline">
                GRN / Invoices / Closure →
              </Link>
            </div>
          </HudFrame>
        ))}
      </div>
      )}
      <PaginationControls page={page} totalPages={totalPages} onChange={setPage} loading={loading} />

      <AnimatePresence>
        {isAdmin && cancelling && (
          <ConfirmModal
            title="Cancel purchase order"
            message={`Cancel PO #${cancelling.id} (${cancelling.product_name})? A cancelled purchase order's status can't be changed afterwards.`}
            confirmLabel="Cancel order"
            cancelLabel="Keep order"
            loading={updatingId === cancelling.id}
            error={cancelError}
            onConfirm={confirmCancel}
            onCancel={() => setCancelling(null)}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {isAdmin && editingDelivery && (
          <DeliveryDetailsModal
            po={editingDelivery}
            onClose={() => setEditingDelivery(null)}
            onSaved={() => {
              setEditingDelivery(null);
              router.refresh("Delivery details saved");
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
