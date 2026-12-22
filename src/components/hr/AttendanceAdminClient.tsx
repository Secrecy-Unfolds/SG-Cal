"use client";

import { useCallback, useState } from "react";
import { useAppRouter } from "@/components/useAppRouter";
import ConfirmModal from "@/components/ConfirmModal";
import AttendanceRecordModal from "@/components/hr/AttendanceRecordModal";
import type { AttendanceRecordRow } from "@/lib/hr";
import { formatMuscatDateTime } from "@/lib/time";
import { formatDateOnly } from "@/lib/procurementDisplay";
import { PaginationControls, useServerPagination } from "@/components/Pagination";
import type { PaginatedResult } from "@/lib/pagination";
import { AnimatePresence } from "motion/react";

// Employees' attendance, with Admin-level add / edit / remove. A day with no
// record is an absence, so "Remove" is how someone is marked absent.
export default function AttendanceAdminClient({
  initial,
  employees,
  readOnly = false,
}: {
  initial: PaginatedResult<AttendanceRecordRow>;
  employees: { id: number; username: string }[];
  readOnly?: boolean;
}) {
  const router = useAppRouter();

  const fetchPage = useCallback(async (page: number, pageSize: number) => {
    const params = new URLSearchParams({ scope: "all", page: String(page), pageSize: String(pageSize) });
    const res = await fetch(`/api/hr/attendance?${params}`);
    if (!res.ok) throw new Error("fetch failed");
    const data = await res.json();
    return { rows: data.records as AttendanceRecordRow[], total: data.total as number };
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
  const [showAdd, setShowAdd] = useState(false);
  const [editing, setEditing] = useState<AttendanceRecordRow | null>(null);
  const [removing, setRemoving] = useState<AttendanceRecordRow | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function afterChange() {
    setShowAdd(false);
    setEditing(null);
    router.refresh("Attendance saved");
  }

  async function handleRemove() {
    if (!removing) return;
    setWorking(true);
    setError(null);
    try {
      const res = await fetch(`/api/hr/attendance/${removing.id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Failed to remove the record");
        return;
      }
      setRemoving(null);
      router.refresh("Attendance record removed", "neutral");
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setWorking(false);
    }
  }

  return (
    <div>
      {!readOnly && (
        <div className="flex justify-end mb-3">
          <span className="btn-glow inline-block">
            <button
              type="button"
              onClick={() => setShowAdd(true)}
              className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium"
            >
              + Add attendance
            </button>
          </span>
        </div>
      )}
      {error && <p className="text-sm text-red-600 dark:text-red-400 mb-3">{error}</p>}
      {fetchError && <p className="text-sm text-red-600 dark:text-red-400 mb-3">{fetchError}</p>}

      {totalCount === 0 ? (
        <p className="text-sm text-black/50 dark:text-white/50">No attendance recorded yet.</p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="text-left text-xs text-black/40 dark:text-white/40 border-b border-black/5 dark:border-white/10">
                  <th className="py-2 pr-4 font-medium">Employee</th>
                  <th className="py-2 pr-4 font-medium">Date</th>
                  <th className="py-2 pr-4 font-medium">Check in</th>
                  <th className="py-2 pr-4 font-medium">Check out</th>
                  {!readOnly && <th className="py-2 font-medium" />}
                </tr>
              </thead>
              <tbody>
                {pageItems.map((r) => (
                  <tr key={r.id} className="border-b border-black/5 dark:border-white/10 last:border-b-0">
                    <td className="py-2 pr-4">{r.username}</td>
                    <td className="py-2 pr-4 text-black/60 dark:text-white/60">
                      {formatDateOnly(r.work_date)}
                      {r.edited_by_username && (
                        <span
                          className="ml-2 text-[10px] rounded-full px-2 py-0.5 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                          title={r.edited_at ? `Edited ${formatMuscatDateTime(new Date(r.edited_at))}` : undefined}
                        >
                          edited by {r.edited_by_username}
                        </span>
                      )}
                    </td>
                    <td className="py-2 pr-4 text-black/60 dark:text-white/60">
                      {formatMuscatDateTime(new Date(r.check_in_at))}
                    </td>
                    <td className="py-2 pr-4 text-black/60 dark:text-white/60">
                      {r.check_out_at ? formatMuscatDateTime(new Date(r.check_out_at)) : "—"}
                      {r.auto_checked_out && (
                        <span
                          className="ml-2 text-[10px] font-semibold uppercase tracking-wide rounded-full px-2 py-0.5 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                          title="No check-out that day: closed at the last time the ERP was open"
                        >
                          Auto
                        </span>
                      )}
                    </td>
                    {!readOnly && (
                      <td className="py-2 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setEditing(r)}
                          className="text-xs text-accent dark:text-blue-300 hover:underline mr-3"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => setRemoving(r)}
                          className="text-xs text-red-600 dark:text-red-400 hover:underline"
                        >
                          Remove
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PaginationControls page={page} totalPages={totalPages} onChange={setPage} loading={loading} />
        </>
      )}

      <AnimatePresence>
        {!readOnly && showAdd && <AttendanceRecordModal employees={employees} onClose={() => setShowAdd(false)} onSaved={afterChange} />}
      </AnimatePresence>
      <AnimatePresence>
        {editing && (
          <AttendanceRecordModal
            employees={employees}
            record={editing}
            onClose={() => setEditing(null)}
            onSaved={afterChange}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {removing && (
          <ConfirmModal
            title="Remove attendance"
            message={`Remove ${removing.username}'s record for ${formatDateOnly(
              removing.work_date
            )}? That day will show as absent (no attendance recorded), and they'll be emailed.`}
            confirmLabel="Remove"
            loading={working}
            error={error}
            onConfirm={handleRemove}
            onCancel={() => setRemoving(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
