"use client";

import { useCallback, useState } from "react";
import { useAppRouter } from "@/components/useAppRouter";
import type { PayrollRunRow } from "@/lib/accounting";
import type { PaginatedResult } from "@/lib/pagination";
import { HudFrame } from "@/components/hud/HudFrame";
import { PaginationControls, useServerPagination } from "@/components/Pagination";
import BusyLabel from "@/components/hud/BusyLabel";
import ConfirmModal from "@/components/ConfirmModal";
import { AnimatePresence } from "motion/react";

function currentMonthInput(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

function formatRunMonth(runMonth: string): string {
  const d = new Date(runMonth);
  return d.toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" });
}

export default function PayrollRunsClient({
  initial,
  isAdmin,
}: {
  initial: PaginatedResult<PayrollRunRow>;
  isAdmin: boolean;
}) {
  const router = useAppRouter();
  const [month, setMonth] = useState(currentMonthInput());
  const [running, setRunning] = useState(false);
  // Run payroll asks first (0.4.66): a month can only be run once, and the
  // run posts one salary expense per paid employee straight to the ledger.
  // A refusal (already run, closed period, network) shows inside the dialog.
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const fetchPage = useCallback(async (page: number, pageSize: number) => {
    const res = await fetch(`/api/accounting/payroll-runs?page=${page}&pageSize=${pageSize}`);
    if (!res.ok) throw new Error("fetch failed");
    const data = await res.json();
    return { rows: data.runs as PayrollRunRow[], total: data.total as number };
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

  async function handleRunPayroll() {
    setRunning(true);
    setError(null);
    setSuccessMessage(null);
    try {
      const runMonth = `${month}-01`;
      const res = await fetch("/api/accounting/payroll-runs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ runMonth }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Failed to run payroll");
        return;
      }
      setConfirming(false);
      setSuccessMessage(`Payroll run — ${data.transactionsCreated} employee${data.transactionsCreated === 1 ? "" : "s"} paid.`);
      router.refresh();
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setRunning(false);
    }
  }

  return (
    <div>
      {isAdmin && (
        <HudFrame
          corners="all"
          className="bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-2xl p-4 mb-4 flex flex-wrap items-end gap-3"
        >
          <div className="space-y-1">
            <label className="text-sm font-medium">Month</label>
            <input
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              className="rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm dark:[color-scheme:dark]"
            />
          </div>
          <span className="btn-glow inline-block">
            <button
              onClick={() => {
                setError(null);
                setSuccessMessage(null);
                setConfirming(true);
              }}
              disabled={running || !month}
              className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium disabled:opacity-50"
            >
              <BusyLabel busy={running} label="Running...">Run payroll</BusyLabel>
            </button>
          </span>
        </HudFrame>
      )}

      {pageError && <p className="text-sm text-red-600 dark:text-red-400 mb-3">{pageError}</p>}
      {successMessage && <p className="text-sm text-green-600 dark:text-green-400 mb-3">{successMessage}</p>}

      <h2 className="font-heading font-semibold text-sm uppercase tracking-wide mb-2">Past runs</h2>
      {totalCount === 0 ? (
        <p className="text-sm text-black/50 dark:text-white/50">No payroll runs yet.</p>
      ) : (
        <div className="space-y-2">
          {pageItems.map((r) => (
            <HudFrame
              key={r.id}
              corners="tl-br"
              className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl p-4"
            >
              <span className="min-w-0 truncate text-sm font-medium">{formatRunMonth(r.run_month)}</span>
              <span className="min-w-0 truncate text-xs text-black/50 dark:text-white/50">
                Run by {r.run_by_username ?? "—"}
              </span>
            </HudFrame>
          ))}
        </div>
      )}
      <PaginationControls page={page} totalPages={totalPages} onChange={setPage} loading={loading} />

      <AnimatePresence>
        {isAdmin && confirming && (
          <ConfirmModal
            title="Run payroll"
            message={`Run payroll for ${formatRunMonth(`${month}-01`)}? This posts one salary expense for every employee with a salary set, dated the 1st of that month. A month can only be run once.`}
            confirmLabel="Run payroll"
            danger={false}
            loading={running}
            error={error}
            onConfirm={handleRunPayroll}
            onCancel={() => setConfirming(false)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
