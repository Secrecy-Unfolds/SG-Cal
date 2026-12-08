"use client";

import { useCallback, useMemo, useState } from "react";
import { PaginationControls, useServerPagination } from "@/components/Pagination";
import type { PaginatedResult } from "@/lib/pagination";
import type { DataAccessKind, DataAccessRow } from "@/lib/dataAccessLog";
import type { FileKind } from "@/lib/storedFiles";
import type { UserBasic } from "@/lib/users";
import { formatMuscat } from "@/lib/time";
import { HudFrame } from "@/components/hud/HudFrame";
import PageHeader from "@/components/hud/PageHeader";

// The Data access page (Super Admin only): who opened a sensitive file
// through /api/files or downloaded a report (lib/dataAccessLog.ts). Same
// layout and server pagination as the Audit Log (AuditLogClient.tsx).

// What the page needs from the Reports catalog (lib/reports/registry.ts,
// server-only) to put a report and its filters in plain words: the report's
// name, each filter's label, a choice list's option labels, and which
// filters hold a person's id.
export type ReportNames = Record<
  string,
  { label: string; fields: Record<string, { label: string; options?: Record<string, string>; source?: string }> }
>;

const FILE_KIND_LABELS: Record<FileKind, string> = {
  "employee-document": "Employee document",
  "vendor-document": "Vendor document",
  "transaction-receipt": "Transaction receipt",
  deliverable: "Deliverable",
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const inputClass =
  "rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent";
const dateInputClass =
  "rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-2 py-1.5 text-sm [color-scheme:light] dark:[color-scheme:dark]";

// "employee-profile" → "Employee profile", for a key nothing else names.
function humanize(key: string): string {
  const words = key.replace(/[-_]+/g, " ").trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : key;
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

// The year matters here (rows are kept 2 years), so not formatMuscatDateTime.
function formatWhen(value: Date | string): string {
  return formatMuscat(new Date(value), {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

function formatDay(value: string): string {
  return formatMuscat(new Date(`${value}T00:00:00Z`), { day: "2-digit", month: "short", year: "numeric" });
}

function describe(row: DataAccessRow, reports: ReportNames, people: Map<number, string>): { main: string; extra: string[] } {
  const d = row.details ?? {};
  if (row.kind === "file") {
    const label = FILE_KIND_LABELS[row.subject as FileKind] ?? humanize(row.subject);
    const main = row.record_id != null ? `${label} #${row.record_id}` : label;
    const extra = typeof d.fileName === "string" && d.fileName ? [d.fileName] : [];
    return { main, extra };
  }

  const report = reports[row.subject];
  const parts = [`Report: ${report?.label ?? humanize(row.subject)}`];
  if (d.format === "pdf" || d.format === "csv") parts.push(d.format.toUpperCase());
  if (typeof d.rows === "number") parts.push(plural(d.rows, "row", "rows"));
  if (typeof d.attachments === "number" && d.attachments > 0) {
    parts.push(`${plural(d.attachments, "document", "documents")} attached`);
  }

  const extra: string[] = [];
  if (d.filters && typeof d.filters === "object" && !Array.isArray(d.filters)) {
    const summary = Object.entries(d.filters as Record<string, unknown>)
      .filter(([, v]) => (typeof v === "string" && v.trim() !== "") || typeof v === "number")
      .map(([key, v]) => {
        const field = report?.fields[key];
        const raw = String(v).trim();
        let value = raw;
        if (field?.options?.[raw]) value = field.options[raw];
        else if (field?.source === "employees") value = people.get(Number(raw)) ?? `#${raw}`;
        else if (field?.source) value = `#${raw}`;
        else if (ISO_DATE.test(raw)) value = formatDay(raw);
        return `${field?.label ?? humanize(key)}: ${value}`;
      });
    if (summary.length > 0) extra.push(summary.join(" · "));
  }
  if (typeof d.from === "string" && d.from) extra.push(`Downloaded from the ${d.from}`);
  return { main: parts.join(" · "), extra };
}

export default function DataAccessClient({
  initial,
  people,
  reports,
}: {
  initial: PaginatedResult<DataAccessRow>;
  people: UserBasic[];
  reports: ReportNames;
}) {
  const [userId, setUserId] = useState("");
  const [kind, setKind] = useState<DataAccessKind | "all">("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [refusedOnly, setRefusedOnly] = useState(false);

  const peopleById = useMemo(() => new Map(people.map((p) => [p.id, p.username])), [people]);

  const fetchPage = useCallback(
    async (page: number, pageSize: number) => {
      const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
      if (userId) params.set("userId", userId);
      if (kind !== "all") params.set("kind", kind);
      if (fromDate) params.set("from", fromDate);
      if (toDate) params.set("to", toDate);
      if (refusedOnly) params.set("refused", "1");
      const res = await fetch(`/api/data-access?${params}`);
      if (!res.ok) throw new Error("fetch failed");
      const data = await res.json();
      return { rows: data.rows as DataAccessRow[], total: data.total as number };
    },
    [userId, kind, fromDate, toDate, refusedOnly]
  );

  const { pageItems, page, setPage, totalPages, totalCount, loading, error } = useServerPagination(initial, fetchPage, {
    resetKey: `${userId}-${kind}-${fromDate}-${toDate}-${refusedOnly}`,
  });

  return (
    <div>
      <PageHeader label="SUPER ADMIN" title="Data access" />
      <p className="text-sm text-black/50 dark:text-white/50 -mt-2 mb-4">
        Who opened sensitive files or downloaded reports, kept for 2 years. &ldquo;Refused&rdquo; means someone tried to
        open a file they aren&apos;t allowed to see.
      </p>

      <div className="flex flex-wrap items-center gap-3 mb-4">
        <select value={userId} onChange={(e) => setUserId(e.target.value)} className={inputClass} aria-label="Person">
          <option value="">Everyone</option>
          {people.map((p) => (
            <option key={p.id} value={String(p.id)}>
              {p.username}
            </option>
          ))}
        </select>
        <select
          value={kind}
          onChange={(e) => setKind(e.target.value as DataAccessKind | "all")}
          className={inputClass}
          aria-label="What"
        >
          <option value="all">Files and reports</option>
          <option value="file">Files opened</option>
          <option value="report">Reports downloaded</option>
        </select>
        <label className="flex items-center gap-2 text-xs text-black/50 dark:text-white/50">
          From
          <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className={dateInputClass} />
        </label>
        <label className="flex items-center gap-2 text-xs text-black/50 dark:text-white/50">
          To
          <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className={dateInputClass} />
        </label>
        <label className="flex items-center gap-2 text-sm cursor-pointer">
          <input
            type="checkbox"
            className="accent-accent"
            checked={refusedOnly}
            onChange={(e) => setRefusedOnly(e.target.checked)}
          />
          Refused attempts only
        </label>
      </div>

      {error && <p className="text-sm text-red-600 dark:text-red-400 mb-3">{error}</p>}

      <HudFrame corners="all" className="bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-2xl">
        <div className="rounded-2xl overflow-hidden">
          {totalCount === 0 ? (
            <p className="text-sm text-black/50 dark:text-white/50 px-4 py-6 text-center">Nothing recorded for these filters.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="text-left text-xs text-black/40 dark:text-white/40 border-b border-black/5 dark:border-white/10">
                    <th className="py-2 pl-4 pr-4 font-medium">When</th>
                    <th className="py-2 pr-4 font-medium">Who</th>
                    <th className="py-2 pr-4 font-medium">What</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((row) => {
                    const { main, extra } = describe(row, reports, peopleById);
                    return (
                      <tr key={row.id} className="border-b border-black/5 dark:border-white/10 last:border-b-0 align-top">
                        <td className="py-2 pl-4 pr-4 whitespace-nowrap text-black/60 dark:text-white/60">
                          {formatWhen(row.accessed_at)}
                        </td>
                        <td className="py-2 pr-4 whitespace-nowrap text-black/60 dark:text-white/60">
                          {row.username || "Unknown"}
                          {row.user_id == null && (
                            <span className="block text-xs text-black/40 dark:text-white/40">Account deleted</span>
                          )}
                        </td>
                        <td className="py-2 pr-4 text-black/60 dark:text-white/60">
                          <div className="flex flex-wrap items-center gap-2">
                            {!row.allowed && (
                              <span className="shrink-0 inline-block text-[10px] font-semibold uppercase tracking-wide rounded-full px-2 py-0.5 bg-red-500/10 dark:bg-red-500/20 text-red-700 dark:text-red-300">
                                Refused
                              </span>
                            )}
                            <span>{main}</span>
                          </div>
                          {extra.map((line, i) => (
                            <p key={i} className="text-xs text-black/40 dark:text-white/40 mt-0.5 break-words">
                              {line}
                            </p>
                          ))}
                        </td>
                      </tr>
                    );
                  })}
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
