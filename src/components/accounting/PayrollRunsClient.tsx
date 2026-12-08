"use client";

import { useCallback } from "react";
import type { PayrollRunRow } from "@/lib/accounting";
import type { PaginatedResult } from "@/lib/pagination";
import { HudFrame } from "@/components/hud/HudFrame";
import { PaginationControls, useServerPagination } from "@/components/Pagination";
import type { BankAccountOption } from "@/lib/financialAccounts";

function formatRunMonth(runMonth: string): string {
  const d = new Date(runMonth);
  return d.toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" });
}

// Accounting → Payroll: the past runs, and (0.5.93) a link to the Payroll
// page where HR prepares, the accountant verifies and the CEO or the Super
// Admin releases. The one-click run is gone.
export default function PayrollRunsClient({
  initial,
}: {
  initial: PaginatedResult<PayrollRunRow>;
  // 0.5.65: the "Paid from" choices.
  bankAccounts: BankAccountOption[];
  isAdmin: boolean;
}) {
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

  return (
    <div>
      {/* 0.5.93 (payroll phase e): payroll is prepared by HR, verified by the
          accountant and released by the CEO or the Super Admin on its own
          page; the one-click run is gone. Past runs stay listed below. */}
      <HudFrame
        corners="all"
        className="bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-2xl p-4 mb-4 flex flex-wrap items-center justify-between gap-3 text-sm"
      >
        <span className="text-black/60 dark:text-white/60">
          Payroll is prepared by HR, verified by the accountant and released by the CEO or the Super Admin.
        </span>
        <a href="/payroll" className="text-accent hover:underline">
          Open Payroll →
        </a>
      </HudFrame>

      {pageError && <p className="text-sm text-red-600 dark:text-red-400 mb-3">{pageError}</p>}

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

    </div>
  );
}
