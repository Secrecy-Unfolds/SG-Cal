"use client";

import { useState } from "react";
import { useAppRouter } from "@/components/useAppRouter";
import type { ErrorReportRow } from "@/lib/errorReports";
import { formatMuscatDateTime } from "@/lib/time";

export default function ErrorReportsPanel({ reports }: { reports: ErrorReportRow[] }) {
  const router = useAppRouter();
  const [workingId, setWorkingId] = useState<number | null>(null);
  // A failed resolve/ignore, shown under that report's buttons.
  const [error, setError] = useState<{ id: number; message: string } | null>(null);

  async function setStatus(id: number, status: "resolved" | "ignored") {
    setWorkingId(id);
    setError(null);
    try {
      const res = await fetch(`/api/error-reports/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError({ id, message: data.error ?? "Failed to update the report" });
        return;
      }
      if (status === "resolved") router.refresh("Report resolved");
      else router.refresh("Report ignored", "neutral");
    } catch {
      setError({ id, message: "Network error — check your connection and try again." });
    } finally {
      setWorkingId(null);
    }
  }

  if (reports.length === 0) {
    return <p className="text-sm text-black/40 dark:text-white/40">No open issues reported.</p>;
  }

  return (
    <div className="space-y-3">
      {reports.map((r) => (
        <div key={r.id} className="text-sm border-b border-black/5 dark:border-white/10 last:border-b-0 pb-3 last:pb-0">
          <div className="flex items-start justify-between gap-3">
            <span className="font-medium text-red-600 dark:text-red-400 truncate">{r.error_message}</span>
            <span className="text-xs text-black/40 dark:text-white/40 shrink-0">{formatMuscatDateTime(r.created_at)}</span>
          </div>
          <div className="text-xs text-black/50 dark:text-white/50 mt-1">
            {r.reported_by_username ?? "Unknown user"}
            {r.path ? ` · ${r.path}` : ""}
          </div>
          {r.user_message && (
            <div className="text-xs text-black/60 dark:text-white/60 mt-1 italic">&ldquo;{r.user_message}&rdquo;</div>
          )}
          <div className="flex gap-3 mt-2">
            <button
              type="button"
              disabled={workingId === r.id}
              onClick={() => setStatus(r.id, "resolved")}
              className="text-xs text-accent dark:text-blue-300 hover:underline disabled:opacity-50"
            >
              Mark resolved
            </button>
            <button
              type="button"
              disabled={workingId === r.id}
              onClick={() => setStatus(r.id, "ignored")}
              className="text-xs text-black/40 dark:text-white/40 hover:underline disabled:opacity-50"
            >
              Ignore
            </button>
          </div>
          {error?.id === r.id && <p className="text-xs text-red-600 dark:text-red-400 mt-1">{error.message}</p>}
        </div>
      ))}
    </div>
  );
}
