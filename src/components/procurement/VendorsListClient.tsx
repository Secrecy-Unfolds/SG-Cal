"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { useAppRouter } from "@/components/useAppRouter";
import ConfirmModal from "@/components/ConfirmModal";
import EditVendorModal from "@/components/procurement/EditVendorModal";
import ImportButton from "@/components/imports/ImportButton";
import VendorDocumentsPanel from "@/components/procurement/VendorDocumentsPanel";
import type { VendorWithProductsRow } from "@/lib/procurement";
import { HudFrame } from "@/components/hud/HudFrame";
import { PaginationControls, useServerPagination } from "@/components/Pagination";
import type { PaginatedResult } from "@/lib/pagination";
import { AnimatePresence } from "motion/react";
import BusyLabel from "@/components/hud/BusyLabel";

export default function VendorsListClient({
  initial,
  isAdmin,
}: {
  initial: PaginatedResult<VendorWithProductsRow>;
  isAdmin: boolean;
}) {
  const router = useAppRouter();
  const [editing, setEditing] = useState<VendorWithProductsRow | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState<VendorWithProductsRow | null>(null);

  const fetchPage = useCallback(async (page: number, pageSize: number) => {
    const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    const res = await fetch(`/api/procurement/vendors?${params}`);
    if (!res.ok) throw new Error("fetch failed");
    const data = await res.json();
    return { rows: data.vendors as VendorWithProductsRow[], total: data.total as number };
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

  async function handleDelete(vendor: VendorWithProductsRow) {
    setConfirmingDelete(null);
    setError(null);
    setDeletingId(vendor.id);
    try {
      const res = await fetch(`/api/procurement/vendors/${vendor.id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Failed to delete vendor");
        return;
      }
      router.refresh("Vendor deleted", "neutral");
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setDeletingId(null);
    }
  }

  // Adding and editing vendors is Admin-level only, the same as the import.
  const importBar = isAdmin ? (
    <div className="flex justify-end mb-4">
      <ImportButton type="vendors" />
    </div>
  ) : null;

  if (totalCount === 0) {
    return (
      <div>
        {importBar}
        <p className="text-sm text-black/50 dark:text-white/50">
          No vendors yet — add one from a product&rsquo;s page, or import a list.
        </p>
      </div>
    );
  }

  return (
    <div>
      {importBar}
      {error && <p className="text-sm text-red-600 dark:text-red-400 mb-4">{error}</p>}
      {fetchError && <p className="text-sm text-red-600 dark:text-red-400 mb-4">{fetchError}</p>}
      <div className="space-y-3">
        {pageItems.map((v) => (
          <HudFrame
            key={v.id}
            corners="tl-br"
            className="bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-2xl p-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-2 mb-2">
              <div className="min-w-0">
                <div className="text-sm font-semibold truncate">{v.name}</div>
                <div className="text-xs text-black/50 dark:text-white/50 truncate">
                  {[v.country, v.niche].filter(Boolean).join(" · ") || "No further details"}
                </div>
                {(v.email || v.phone) && (
                  <div className="text-xs text-black/50 dark:text-white/50 truncate">
                    {[v.email, v.phone].filter(Boolean).join(" · ")}
                  </div>
                )}
                {v.website && (
                  <a
                    href={v.website}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block text-xs text-accent dark:text-blue-300 hover:underline truncate"
                  >
                    {v.website.replace(/^https?:\/\//, "").replace(/\/$/, "")}
                  </a>
                )}
              </div>
              {isAdmin && (
                <div className="shrink-0 flex gap-2">
                  <span className="btn-glow inline-block">
                    <button
                      type="button"
                      onClick={() => setEditing(v)}
                      className="text-xs btn-skew border border-black/10 dark:border-white/10 px-3 py-1.5 hover:bg-black/[0.03] dark:hover:bg-white/5"
                    >
                      Edit
                    </button>
                  </span>
                  <span className="btn-glow-red inline-block">
                    <button
                      type="button"
                      onClick={() => setConfirmingDelete(v)}
                      disabled={deletingId === v.id}
                      className="text-xs btn-skew border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 px-3 py-1.5 disabled:opacity-50"
                    >
                      <BusyLabel busy={deletingId === v.id} label="Deleting...">Delete</BusyLabel>
                    </button>
                  </span>
                </div>
              )}
            </div>

            <div className="text-xs text-black/40 dark:text-white/40 uppercase tracking-wide mb-1">
              Supplies {v.products.length} product{v.products.length === 1 ? "" : "s"}
            </div>
            {v.products.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {v.products.map((p) => (
                  <Link
                    key={p.id}
                    href={`/procurement/${p.id}`}
                    className="text-xs rounded-full px-2.5 py-1 bg-black/5 dark:bg-white/10 hover:bg-black/10 dark:hover:bg-white/20"
                  >
                    {p.name}
                  </Link>
                ))}
              </div>
            )}

            <VendorDocumentsPanel vendorId={v.id} documents={v.documents} onChanged={() => router.refresh()} canManage={isAdmin} />
          </HudFrame>
        ))}
      </div>
      <PaginationControls page={page} totalPages={totalPages} onChange={setPage} loading={loading} />

      <AnimatePresence>
        {editing && (
          <EditVendorModal
            vendor={editing}
            onClose={() => setEditing(null)}
            onSaved={() => {
              setEditing(null);
              router.refresh("Vendor saved");
            }}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {confirmingDelete && (
          <ConfirmModal
            title="Delete vendor"
            message={`Delete "${confirmingDelete.name}"? ${
              confirmingDelete.products.length === 0
                ? "It isn't linked to any products."
                : `It will be removed from ${confirmingDelete.products.length} product${
                    confirmingDelete.products.length === 1 ? "" : "s"
                  }.`
            }`}
            confirmLabel="Delete"
            loading={deletingId === confirmingDelete.id}
            onConfirm={() => handleDelete(confirmingDelete)}
            onCancel={() => setConfirmingDelete(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
