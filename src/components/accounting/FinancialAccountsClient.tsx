"use client";

import { useCallback, useState } from "react";
import { useAppRouter } from "@/components/useAppRouter";
import ConfirmModal from "@/components/ConfirmModal";
import FinancialAccountFormModal from "@/components/accounting/FinancialAccountFormModal";
import type { FinancialAccountRow } from "@/lib/financialAccounts";
import type { PaginatedResult } from "@/lib/pagination";
import { FINANCIAL_ACCOUNT_TYPE_LABELS } from "@/lib/accountingDisplay";
import { formatMoney } from "@/lib/procurementDisplay";
import { HudFrame } from "@/components/hud/HudFrame";
import { PaginationControls, useServerPagination } from "@/components/Pagination";
import { AnimatePresence } from "motion/react";

export default function FinancialAccountsClient({
  initial,
  isAdmin,
}: {
  initial: PaginatedResult<FinancialAccountRow>;
  isAdmin: boolean;
}) {
  const router = useAppRouter();
  const [showCreate, setShowCreate] = useState(false);
  const [editing, setEditing] = useState<FinancialAccountRow | null>(null);
  const [deleting, setDeleting] = useState<FinancialAccountRow | null>(null);
  const [working, setWorking] = useState(false);
  // Why the delete failed, shown in the confirm dialog.
  const [error, setError] = useState<string | null>(null);

  const fetchPage = useCallback(async (page: number, pageSize: number) => {
    const res = await fetch(`/api/financial-accounts?page=${page}&pageSize=${pageSize}`);
    if (!res.ok) throw new Error("fetch failed");
    const data = await res.json();
    return { rows: data.accounts as FinancialAccountRow[], total: data.total as number };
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
      const res = await fetch(`/api/financial-accounts/${deleting.id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Failed to delete account");
        return;
      }
      setDeleting(null);
      router.refresh("Account deleted", "neutral");
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setWorking(false);
    }
  }

  return (
    <div>
      {pageError && <p className="text-sm text-red-600 dark:text-red-400 mb-4">{pageError}</p>}

      {isAdmin && (
        <div className="flex justify-end mb-4">
          <span className="btn-glow inline-block">
            <button onClick={() => setShowCreate(true)} className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium">
              + Add Account
            </button>
          </span>
        </div>
      )}

      {totalCount === 0 ? (
        <p className="text-sm text-black/50 dark:text-white/50">No bank/cash accounts yet — transactions show as &quot;Unassigned&quot;.</p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {pageItems.map((a) => (
            <HudFrame
              key={a.id}
              corners="tl-br"
              className="bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl p-4"
            >
              <div className="flex items-start justify-between gap-2 mb-2">
                <div className="min-w-0">
                  <div className="text-sm font-semibold truncate">{a.name}</div>
                  <div className="text-xs text-black/50 dark:text-white/50">
                    {FINANCIAL_ACCOUNT_TYPE_LABELS[a.account_type]} · {a.currency}
                  </div>
                </div>
                {isAdmin && (
                  <div className="shrink-0 flex gap-2">
                    <button onClick={() => setEditing(a)} className="text-xs text-accent hover:underline">
                      Edit
                    </button>
                    <button onClick={() => setDeleting(a)} className="text-xs text-red-600 dark:text-red-400 hover:underline">
                      Delete
                    </button>
                  </div>
                )}
              </div>
              <div className={`text-lg font-semibold ${parseFloat(a.balance) < 0 ? "text-red-600 dark:text-red-400" : ""}`}>
                {formatMoney(a.balance, a.currency)}
              </div>
            </HudFrame>
          ))}
        </div>
      )}
      <PaginationControls page={page} totalPages={totalPages} onChange={setPage} loading={loading} />

      <AnimatePresence>
        {isAdmin && showCreate && (
          <FinancialAccountFormModal
            onClose={() => setShowCreate(false)}
            onSaved={() => {
              setShowCreate(false);
              router.refresh("Account added");
            }}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {isAdmin && editing && (
          <FinancialAccountFormModal
            account={editing}
            onClose={() => setEditing(null)}
            onSaved={() => {
              setEditing(null);
              router.refresh("Account saved");
            }}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {deleting && (
          <ConfirmModal
            title="Delete account"
            message={`Delete "${deleting.name}"? Transactions linked to it become unassigned, not deleted.`}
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
