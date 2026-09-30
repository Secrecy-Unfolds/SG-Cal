"use client";

import { useCallback, useState } from "react";
import { PaginationControls, useServerPagination } from "@/components/Pagination";
import type { PaginatedResult } from "@/lib/pagination";
import type { AuditEntityType, AuditLogRow } from "@/lib/auditLog";
import { ENTITY_TYPE_LABELS, humanizeAuditField } from "@/lib/auditDisplay";
import { formatMuscatDateTime } from "@/lib/time";
import { HudFrame } from "@/components/hud/HudFrame";
import PageHeader from "@/components/hud/PageHeader";

const ENTITY_TYPE_OPTIONS: AuditEntityType[] = [
  "user",
  "accounting_transaction",
  "financial_account",
  "payroll_run",
  "employee_details",
];

export default function AuditLogClient({ initial }: { initial: PaginatedResult<AuditLogRow> }) {
  const [entityTypeFilter, setEntityTypeFilter] = useState<AuditEntityType | "all">("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  const fetchPage = useCallback(
    async (page: number, pageSize: number) => {
      const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
      if (entityTypeFilter !== "all") params.set("entityType", entityTypeFilter);
      if (fromDate) params.set("from", fromDate);
      if (toDate) params.set("to", toDate);
      const res = await fetch(`/api/audit-log?${params}`);
      if (!res.ok) throw new Error("fetch failed");
      const data = await res.json();
      return { rows: data.entries as AuditLogRow[], total: data.total as number };
    },
    [entityTypeFilter, fromDate, toDate]
  );

  const {
    pageItems,
    page,
    setPage,
    totalPages,
    totalCount,
    loading,
    error,
  } = useServerPagination(initial, fetchPage, { resetKey: `${entityTypeFilter}-${fromDate}-${toDate}` });

  return (
    <div>
      <PageHeader label="ADMIN" title="Audit Log" />

      <div className="flex flex-wrap items-center gap-3 mb-4">
        <select
          value={entityTypeFilter}
          onChange={(e) => setEntityTypeFilter(e.target.value as AuditEntityType | "all")}
          className="rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent"
        >
          <option value="all">All entity types</option>
          {ENTITY_TYPE_OPTIONS.map((t) => (
            <option key={t} value={t}>
              {ENTITY_TYPE_LABELS[t]}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-2 text-xs text-black/50 dark:text-white/50">
          From
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-2 py-1.5 text-sm [color-scheme:light] dark:[color-scheme:dark]"
          />
        </label>
        <label className="flex items-center gap-2 text-xs text-black/50 dark:text-white/50">
          To
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-2 py-1.5 text-sm [color-scheme:light] dark:[color-scheme:dark]"
          />
        </label>
      </div>

      {error && <p className="text-sm text-red-600 dark:text-red-400 mb-3">{error}</p>}

      <HudFrame corners="all" className="bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-2xl">
        <div className="rounded-2xl overflow-hidden">
          {totalCount === 0 ? (
            <p className="text-sm text-black/50 dark:text-white/50 px-4 py-6 text-center">No audit entries match.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="text-left text-xs text-black/40 dark:text-white/40 border-b border-black/5 dark:border-white/10">
                    <th className="py-2 pl-4 pr-4 font-medium">Timestamp</th>
                    <th className="py-2 pr-4 font-medium">Actor</th>
                    <th className="py-2 pr-4 font-medium">Entity</th>
                    <th className="py-2 pr-4 font-medium">Field</th>
                    <th className="py-2 pr-4 font-medium">Old → New</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((row) => (
                    <tr key={row.id} className="border-b border-black/5 dark:border-white/10 last:border-b-0 align-top">
                      <td className="py-2 pl-4 pr-4 whitespace-nowrap text-black/60 dark:text-white/60">
                        {formatMuscatDateTime(new Date(row.changed_at))}
                      </td>
                      <td className="py-2 pr-4 text-black/60 dark:text-white/60">
                        {row.changed_by_username ?? "Deleted user"}
                      </td>
                      <td className="py-2 pr-4 text-black/60 dark:text-white/60">
                        {ENTITY_TYPE_LABELS[row.entity_type]} #{row.entity_id}
                      </td>
                      <td className="py-2 pr-4 text-black/60 dark:text-white/60">{humanizeAuditField(row.field)}</td>
                      <td className="py-2 pr-4 text-black/60 dark:text-white/60">
                        {row.old_value ?? "—"} → {row.new_value ?? "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </HudFrame>
      <PaginationControls page={page} totalPages={totalPages} onChange={setPage} loading={loading} />
    </div>
  );
}
