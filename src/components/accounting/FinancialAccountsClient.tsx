"use client";

import { useCallback, useState } from "react";
import { useAppRouter } from "@/components/useAppRouter";
import ConfirmModal from "@/components/ConfirmModal";
import FinancialAccountFormModal from "@/components/accounting/FinancialAccountFormModal";
import type { BankLedgerStatus, FinancialAccountRow } from "@/lib/financialAccounts";
import type { PaginatedResult } from "@/lib/pagination";
import { FINANCIAL_ACCOUNT_TYPE_LABELS } from "@/lib/accountingDisplay";
import { formatMoney } from "@/lib/procurementDisplay";
import { HudFrame } from "@/components/hud/HudFrame";
import { PaginationControls, useServerPagination } from "@/components/Pagination";
import { AnimatePresence } from "motion/react";

export default function FinancialAccountsClient({
  initial,
  bankStatus,
  isAdmin,
}: {
  initial: PaginatedResult<FinancialAccountRow>;
  // 0.5.62: balances come from the General Ledger; this says what isn't on
  // any account yet, and what isn't in the ledger yet.
  bankStatus: BankLedgerStatus;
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

      {bankStatus.unassigned.length > 0 && (
        <HudFrame
          corners="tl-br"
          className="mt-4 bg-amber-500/5 dark:bg-amber-500/10 border border-amber-500/30 rounded-xl p-4"
        >
          <div className="text-sm font-semibold">Bank — main (not on a bank or cash account)</div>
          <p className="text-xs text-black/60 dark:text-white/60 mt-1">
            Money the ledger holds without a bank or cash account: invoice payments, payroll, recurring entries,
            capital, payouts and vendor payments, and transactions saved as &quot;Unassigned&quot;.
          </p>
          <div className="flex flex-wrap gap-x-6 gap-y-1 mt-2">
            {bankStatus.unassigned.map((u) => (
              <span
                key={u.currency}
                className={`text-lg font-semibold ${parseFloat(u.balance) < 0 ? "text-red-600 dark:text-red-400" : ""}`}
              >
                {formatMoney(u.balance, u.currency)}
              </span>
            ))}
          </div>
        </HudFrame>
      )}

      {(bankStatus.historyToConvert > 0 || bankStatus.waitingToPost > 0) && (
        <div className="mt-4 space-y-1 text-xs text-black/60 dark:text-white/60">
          <p>Balances are what the General Ledger holds.</p>
          {bankStatus.historyToConvert > 0 && (
            <p>
              {bankStatus.historyToConvert} older record{bankStatus.historyToConvert === 1 ? " isn't" : "s aren't"} in
              the ledger yet, so {bankStatus.historyToConvert === 1 ? "it doesn't" : "they don't"} count here. A Super
              Admin can add them under General Ledger → Convert history.
            </p>
          )}
          {bankStatus.waitingToPost > 0 && (
            <p>
              {bankStatus.waitingToPost} record{bankStatus.waitingToPost === 1 ? " is" : "s are"} waiting to post to the
              ledger (General Ledger → Waiting to post) and {bankStatus.waitingToPost === 1 ? "isn't" : "aren't"} counted
              yet.
            </p>
          )}
        </div>
      )}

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
