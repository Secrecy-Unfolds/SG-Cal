"use client";

import { useCallback, useState } from "react";
import { useAppRouter } from "@/components/useAppRouter";
import ConfirmModal from "@/components/ConfirmModal";
import CustomerFormModal from "@/components/accounting/CustomerFormModal";
import ImportButton from "@/components/imports/ImportButton";
import type { CustomerRow } from "@/lib/customers";
import type { PaginatedResult } from "@/lib/pagination";
import { HudFrame } from "@/components/hud/HudFrame";
import { PaginationControls, useServerPagination } from "@/components/Pagination";
import { AnimatePresence } from "motion/react";

export default function CustomersClient({
  initial,
  isAdmin,
}: {
  initial: PaginatedResult<CustomerRow>;
  isAdmin: boolean;
}) {
  const router = useAppRouter();
  const [showCreate, setShowCreate] = useState(false);
  const [editing, setEditing] = useState<CustomerRow | null>(null);
  const [deleting, setDeleting] = useState<CustomerRow | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchPage = useCallback(async (page: number, pageSize: number) => {
    const res = await fetch(`/api/customers?page=${page}&pageSize=${pageSize}`);
    if (!res.ok) throw new Error("fetch failed");
    const data = await res.json();
    return { rows: data.customers as CustomerRow[], total: data.total as number };
  }, []);

  const {
    pageItems,
    page,
    setPage,
    totalPages,
    totalCount,
    loading,
    error: pageError,
  } = useServerPagination(initial, fetchPage);

  async function handleDelete() {
    if (!deleting) return;
    setWorking(true);
    setError(null);
    try {
      const res = await fetch(`/api/customers/${deleting.id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Failed to delete customer");
        return;
      }
      setDeleting(null);
      router.refresh("Customer deleted", "neutral");
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setWorking(false);
    }
  }

  return (
    <div>
      {error && <p className="text-sm text-red-600 dark:text-red-400 mb-4">{error}</p>}
      {pageError && <p className="text-sm text-red-600 dark:text-red-400 mb-4">{pageError}</p>}

      {isAdmin && (
        <div className="flex flex-wrap justify-end items-center gap-2 mb-4">
          {/* The customer form is Admin-level only, the same as the import. */}
          <ImportButton type="customers" />
          <span className="btn-glow inline-block">
            <button onClick={() => setShowCreate(true)} className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium">
              + Add Customer
            </button>
          </span>
        </div>
      )}

      {totalCount === 0 ? (
        <p className="text-sm text-black/50 dark:text-white/50">No customers yet.</p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {pageItems.map((c) => (
            <HudFrame
              key={c.id}
              corners="tl-br"
              className="bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl p-4"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm font-semibold truncate">{c.name}</div>
                  <div className="text-xs text-black/50 dark:text-white/50 truncate">
                    {[c.email, c.contact].filter(Boolean).join(" · ") || "No further details"}
                  </div>
                  {c.address && <div className="text-xs text-black/40 dark:text-white/40 truncate mt-1">{c.address}</div>}
                </div>
                {isAdmin && (
                  <div className="shrink-0 flex gap-2">
                    <button onClick={() => setEditing(c)} className="text-xs text-accent hover:underline">
                      Edit
                    </button>
                    <button onClick={() => setDeleting(c)} className="text-xs text-red-600 dark:text-red-400 hover:underline">
                      Delete
                    </button>
                  </div>
                )}
              </div>
            </HudFrame>
          ))}
        </div>
      )}
      <PaginationControls page={page} totalPages={totalPages} onChange={setPage} loading={loading} />

      <AnimatePresence>
        {isAdmin && showCreate && (
          <CustomerFormModal
            onClose={() => setShowCreate(false)}
            onSaved={() => {
              setShowCreate(false);
              router.refresh("Customer added");
            }}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {isAdmin && editing && (
          <CustomerFormModal
            customer={editing}
            onClose={() => setEditing(null)}
            onSaved={() => {
              setEditing(null);
              router.refresh("Customer saved");
            }}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {deleting && (
          <ConfirmModal
            title="Delete customer"
            message={`Delete "${deleting.name}"? Only a customer with no invoices or sales orders can be deleted.`}
            confirmLabel="Delete"
            loading={working}
            error={error}
            onConfirm={handleDelete}
            onCancel={() => setDeleting(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
