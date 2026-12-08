"use client";

import { useCallback, useState } from "react";
import { useAppRouter } from "@/components/useAppRouter";
import Link from "next/link";
import ProductFormModal, { ProductData } from "@/components/procurement/ProductFormModal";
import ImportButton from "@/components/imports/ImportButton";
import {
  computeCapitalNeeded,
  formatDateOnly,
  formatMoney,
  PROCUREMENT_STATUS_BADGE_CLASS,
  PROCUREMENT_STATUS_LABELS,
} from "@/lib/procurementDisplay";
import { PaginationControls, useServerPagination } from "@/components/Pagination";
import type { PaginatedResult } from "@/lib/pagination";
import { AnimatePresence } from "motion/react";

export default function ProcurementListClient({
  initial,
  isAdmin,
}: {
  initial: PaginatedResult<ProductData>;
  isAdmin: boolean;
}) {
  const router = useAppRouter();
  const [showCreate, setShowCreate] = useState(false);

  const fetchPage = useCallback(async (page: number, pageSize: number) => {
    const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    const res = await fetch(`/api/procurement/products?${params}`);
    if (!res.ok) throw new Error("fetch failed");
    const data = await res.json();
    return { rows: data.products as ProductData[], total: data.total as number };
  }, []);

  const { pageItems, page, setPage, totalPages, totalCount, loading, error } = useServerPagination(initial, fetchPage);

  return (
    <div>
      {isAdmin && (
        <div className="flex flex-wrap items-center justify-end gap-2 mb-4">
          {/* Products are Admin-level only, the same as the import. */}
          <ImportButton type="products" />
          <span className="btn-glow inline-block">
            <button
              onClick={() => setShowCreate(true)}
              className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium"
            >
              + New Product
            </button>
          </span>
        </div>
      )}

      {error && <p className="text-sm text-red-600 dark:text-red-400 mb-3">{error}</p>}

      {totalCount === 0 ? (
        <p className="text-sm text-black/50 dark:text-white/50">No products yet — add the first one.</p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {pageItems.map((p) => (
            <Link
              key={p.id}
              href={`/procurement/${p.id}`}
              className="block bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-2xl overflow-hidden hover:border-accent/40 card-glow"
            >
              <div className="aspect-[16/9] bg-black/5 dark:bg-white/5 flex items-center justify-center">
                {p.picture_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.picture_url} alt={p.name} className="w-full h-full object-cover" />
                ) : (
                  <span className="text-3xl text-black/20 dark:text-white/20">📦</span>
                )}
              </div>
              <div className="p-3 space-y-1">
                <div className="flex items-center gap-1.5">
                  <span
                    className={`inline-block text-[10px] font-semibold uppercase tracking-wide rounded-full px-2 py-0.5 ${PROCUREMENT_STATUS_BADGE_CLASS[p.status]}`}
                  >
                    {PROCUREMENT_STATUS_LABELS[p.status]}
                  </span>
                  {p.notifications_muted && (
                    <span
                      title="Notifications muted for this product"
                      className="inline-block text-[10px] font-semibold uppercase tracking-wide rounded-full px-2 py-0.5 bg-black/5 dark:bg-white/10 text-black/40 dark:text-white/40"
                    >
                      Muted
                    </span>
                  )}
                </div>
                <div className="text-sm font-medium truncate">{p.name}</div>
                <div className="text-xs text-black/50 dark:text-white/50">
                  Needed by {formatDateOnly(p.required_by)}
                </div>
                <div className="text-xs text-black/50 dark:text-white/50">
                  {formatMoney(
                    computeCapitalNeeded({
                      unitPrice: p.unit_price,
                      quantityNeeded: p.quantity_needed,
                      shippingCost: p.shipping_cost,
                      customsCost: p.customs_cost,
                    }),
                    p.currency
                  )}
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
      <PaginationControls page={page} totalPages={totalPages} onChange={setPage} loading={loading} />

      <AnimatePresence>
        {isAdmin && showCreate && (
          <ProductFormModal
            onClose={() => setShowCreate(false)}
            onSaved={() => {
              setShowCreate(false);
              router.refresh("Product added");
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
