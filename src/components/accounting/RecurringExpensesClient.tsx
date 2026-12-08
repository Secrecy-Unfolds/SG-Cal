"use client";

import { useCallback, useState } from "react";
import { useAppRouter } from "@/components/useAppRouter";
import ConfirmModal from "@/components/ConfirmModal";
import RecurringExpenseFormModal from "@/components/accounting/RecurringExpenseFormModal";
import type { RecurringExpenseRow } from "@/lib/recurringExpenses";
import type { PaginatedResult } from "@/lib/pagination";
import type { ProjectWithTeams } from "@/lib/projects";
import { RECURRING_EXPENSE_FREQUENCY_LABELS } from "@/lib/accountingDisplay";
import { formatMoney } from "@/lib/procurementDisplay";
import { HudFrame } from "@/components/hud/HudFrame";
import { PaginationControls, useServerPagination } from "@/components/Pagination";
import { AnimatePresence } from "motion/react";
import type { BankAccountOption } from "@/lib/financialAccounts";

export default function RecurringExpensesClient({
  initial,
  projects,
  bankAccounts,
  isAdmin,
}: {
  initial: PaginatedResult<RecurringExpenseRow>;
  // v4 per-record narrowing — feeds the New Recurring Expense modal's
  // Team/Project picker.
  projects: ProjectWithTeams[];
  // 0.5.65: the bank and cash accounts its form offers.
  bankAccounts: BankAccountOption[];
  isAdmin: boolean;
}) {
  const router = useAppRouter();
  const [showCreate, setShowCreate] = useState(false);
  const [editing, setEditing] = useState<RecurringExpenseRow | null>(null);
  const [deleting, setDeleting] = useState<RecurringExpenseRow | null>(null);
  const [working, setWorking] = useState(false);
  // Why the delete failed, shown in the confirm dialog.
  const [error, setError] = useState<string | null>(null);

  const fetchPage = useCallback(async (page: number, pageSize: number) => {
    const res = await fetch(`/api/recurring-expenses?page=${page}&pageSize=${pageSize}`);
    if (!res.ok) throw new Error("fetch failed");
    const data = await res.json();
    return { rows: data.recurring as RecurringExpenseRow[], total: data.total as number };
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
      const res = await fetch(`/api/recurring-expenses/${deleting.id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Failed to delete recurring expense");
        return;
      }
      setDeleting(null);
      router.refresh("Recurring expense deleted", "neutral");
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setWorking(false);
    }
  }

  return (
    <div>
      {isAdmin && (
        <div className="flex justify-end mb-4">
          <span className="btn-glow inline-block">
            <button onClick={() => setShowCreate(true)} className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium">
              + Add Recurring Expense
            </button>
          </span>
        </div>
      )}

      {pageError && <p className="text-sm text-red-600 dark:text-red-400 mb-4">{pageError}</p>}

      {totalCount === 0 ? (
        <p className="text-sm text-black/50 dark:text-white/50">No recurring expenses yet.</p>
      ) : (
        <div className="space-y-2">
          {pageItems.map((r) => (
            <HudFrame
              key={r.id}
              corners="tl-br"
              className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl p-4"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2 mb-1 flex-wrap">
                  <span className="shrink-0 inline-block text-[10px] font-semibold uppercase tracking-wide rounded-full px-2 py-0.5 bg-black/5 dark:bg-white/10">
                    {RECURRING_EXPENSE_FREQUENCY_LABELS[r.frequency]}
                  </span>
                  {!r.active && (
                    <span className="shrink-0 inline-block text-[10px] font-semibold uppercase tracking-wide rounded-full px-2 py-0.5 bg-black/5 dark:bg-white/10 text-black/40 dark:text-white/40">
                      Inactive
                    </span>
                  )}
                  <span className="min-w-0 truncate text-sm font-medium">{r.description || r.category || "—"}</span>
                </div>
                <div className="text-xs text-black/50 dark:text-white/50 truncate">
                  {r.category ? `${r.category} · ` : ""}Next run {r.next_run_date}
                </div>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <span className="text-sm font-medium">{formatMoney(r.amount, r.currency)}</span>
                {isAdmin && (
                  <button onClick={() => setEditing(r)} className="text-xs text-accent hover:underline">
                    Edit
                  </button>
                )}
                {isAdmin && (
                  <button onClick={() => setDeleting(r)} className="text-xs text-red-600 dark:text-red-400 hover:underline">
                    Delete
                  </button>
                )}
              </div>
            </HudFrame>
          ))}
        </div>
      )}
      <PaginationControls page={page} totalPages={totalPages} onChange={setPage} loading={loading} />

      <AnimatePresence>
        {isAdmin && showCreate && (
          <RecurringExpenseFormModal
            projects={projects}
            bankAccounts={bankAccounts}
            onClose={() => setShowCreate(false)}
            onSaved={() => {
              setShowCreate(false);
              router.refresh("Recurring expense added");
            }}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {isAdmin && editing && (
          <RecurringExpenseFormModal
            recurring={editing}
            projects={projects}
            bankAccounts={bankAccounts}
            onClose={() => setEditing(null)}
            onSaved={() => {
              setEditing(null);
              router.refresh("Recurring expense saved");
            }}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {deleting && (
          <ConfirmModal
            title="Delete recurring expense"
            message={`Delete "${deleting.description || deleting.category || "this recurring expense"}"?`}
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
