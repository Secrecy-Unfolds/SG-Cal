"use client";

import { useCallback, useState } from "react";
import { useAppRouter } from "@/components/useAppRouter";
import ConfirmModal from "@/components/ConfirmModal";
import type { LeaveRequestRow } from "@/lib/hr";
import {
  LEAVE_STATUS_BADGE_CLASS,
  LEAVE_STATUS_LABELS,
  countLeaveDays,
  countLeaveDaysInYear,
  formatDays,
  type LeaveBalance,
} from "@/lib/hrDisplay";
import { formatDateOnly } from "@/lib/procurementDisplay";
import { HudFrame } from "@/components/hud/HudFrame";
import { PaginationControls, useServerPagination } from "@/components/Pagination";
import type { PaginatedResult } from "@/lib/pagination";
import { AnimatePresence } from "motion/react";
import { LEAVE_TYPE_LABELS } from "@/lib/payrollDisplay";

type PendingDecision = { request: LeaveRequestRow; status: "approved" | "rejected" };

export default function LeaveRequestsAdminClient({
  initial,
  balances,
  holidays,
  readOnly = false,
}: {
  initial: PaginatedResult<LeaveRequestRow>;
  balances: Record<number, LeaveBalance>;
  holidays: string[];
  // Organization structure Phase 4: a department-module viewer sees the
  // list but not the Approve/Reject controls — decisions stay Admin-level.
  readOnly?: boolean;
}) {
  const router = useAppRouter();
  const [pending, setPending] = useState<PendingDecision | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchPage = useCallback(async (page: number, pageSize: number) => {
    const params = new URLSearchParams({ scope: "all", page: String(page), pageSize: String(pageSize) });
    const res = await fetch(`/api/hr/leave-requests?${params}`);
    if (!res.ok) throw new Error("fetch failed");
    const data = await res.json();
    return { rows: data.requests as LeaveRequestRow[], total: data.total as number };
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

  async function decide() {
    if (!pending) return;
    setWorking(true);
    setError(null);
    try {
      const res = await fetch(`/api/hr/leave-requests/${pending.request.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: pending.status }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Failed to save decision");
        return;
      }
      setPending(null);
      if (pending.status === "approved") router.refresh("Leave approved");
      else router.refresh("Leave rejected", "neutral");
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setWorking(false);
    }
  }

  return (
    <div>
      {error && <p className="text-sm text-red-600 dark:text-red-400 mb-3">{error}</p>}
      {fetchError && <p className="text-sm text-red-600 dark:text-red-400 mb-3">{fetchError}</p>}

      {totalCount === 0 ? (
        <p className="text-sm text-black/50 dark:text-white/50">No leave requests yet.</p>
      ) : (
        <div className="space-y-2">
          {pageItems.map((r) => (
            <HudFrame
              key={r.id}
              corners="tl-br"
              className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl p-4"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2 mb-1">
                  <span className="min-w-0 truncate text-sm font-medium">{r.username}</span>
                  <span
                    className={`shrink-0 inline-block text-[10px] font-semibold uppercase tracking-wide rounded-full px-2 py-0.5 ${LEAVE_STATUS_BADGE_CLASS[r.status]}`}
                  >
                    {LEAVE_STATUS_LABELS[r.status]}
                  </span>
                  {r.leave_type && r.leave_type !== "annual" && (
                    <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wide rounded-full px-2 py-0.5 bg-black/5 dark:bg-white/10">
                      {LEAVE_TYPE_LABELS[r.leave_type]}
                    </span>
                  )}
                </div>
                <div className="text-xs text-black/50 dark:text-white/50">
                  {formatDateOnly(r.start_date)}
                  {r.start_date !== r.end_date ? ` – ${formatDateOnly(r.end_date)}` : ""}
                </div>
                {(() => {
                  const days = countLeaveDays(r.start_date, r.end_date, holidays);
                  const balance = balances[r.user_id];
                  const year = Number(r.start_date.slice(0, 4));
                  const remaining = balance && balance.year === year ? balance.remaining : null;
                  const exceeds =
                    r.status === "pending" &&
                    remaining !== null &&
                    countLeaveDaysInYear(r.start_date, r.end_date, holidays, year) > remaining;
                  return (
                    <div className="text-xs mt-1">
                      <span className="text-black/60 dark:text-white/60">{formatDays(days)}</span>
                      {balance && balance.year === year && (
                        <span className="text-black/40 dark:text-white/40">
                          {balance.allowance === null
                            ? " · no allowance set"
                            : ` · ${formatDays(balance.remaining ?? 0)} left of ${formatDays(balance.allowance)} in ${balance.year}`}
                        </span>
                      )}
                      {exceeds && (
                        <span className="ml-2 text-amber-600 dark:text-amber-400 font-medium">
                          Exceeds remaining balance
                        </span>
                      )}
                    </div>
                  );
                })()}
                {r.reason && <div className="text-xs text-black/40 dark:text-white/40 mt-1">{r.reason}</div>}
                {r.status !== "pending" && r.decided_by_username && (
                  <div className="text-xs text-black/40 dark:text-white/40 mt-1">
                    Decided by {r.decided_by_username}
                  </div>
                )}
              </div>
              {!readOnly && r.status === "pending" && (
                <div className="flex gap-2 shrink-0">
                  <span className="btn-glow inline-block">
                    <button
                      type="button"
                      onClick={() => setPending({ request: r, status: "approved" })}
                      className="btn-skew border border-black/10 dark:border-white/10 px-3 py-1.5 text-xs text-green-700 dark:text-green-300 hover:bg-black/[0.03] dark:hover:bg-white/5"
                    >
                      Approve
                    </button>
                  </span>
                  <span className="btn-glow inline-block">
                    <button
                      type="button"
                      onClick={() => setPending({ request: r, status: "rejected" })}
                      className="btn-skew border border-black/10 dark:border-white/10 px-3 py-1.5 text-xs text-red-600 dark:text-red-400 hover:bg-black/[0.03] dark:hover:bg-white/5"
                    >
                      Reject
                    </button>
                  </span>
                </div>
              )}
            </HudFrame>
          ))}
        </div>
      )}
      <PaginationControls page={page} totalPages={totalPages} onChange={setPage} loading={loading} />

      <AnimatePresence>
        {pending && (
          <ConfirmModal
            title={pending.status === "approved" ? "Approve leave request" : "Reject leave request"}
            message={`${pending.status === "approved" ? "Approve" : "Reject"} ${pending.request.username}'s request for ${formatDateOnly(
              pending.request.start_date
            )}${pending.request.start_date !== pending.request.end_date ? ` – ${formatDateOnly(pending.request.end_date)}` : ""}?`}
            confirmLabel={pending.status === "approved" ? "Approve" : "Reject"}
            danger={pending.status === "rejected"}
            loading={working}
            error={error}
            onConfirm={decide}
            onCancel={() => setPending(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
