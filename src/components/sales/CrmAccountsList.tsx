"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Search } from "lucide-react";
import { AnimatePresence } from "motion/react";
import PageHeader from "@/components/hud/PageHeader";
import { PaginationControls, useServerPagination } from "@/components/Pagination";
import { useAppRouter } from "@/components/useAppRouter";
import CrmAccountFormModal from "@/components/sales/CrmAccountFormModal";
import ImportButton from "@/components/imports/ImportButton";
import type { PaginatedResult } from "@/lib/pagination";
import type { CrmAccountRow, CrmOwnerOption } from "@/lib/crm";
import {
  CRM_ORG_TYPES,
  CRM_ORG_TYPE_LABELS,
  CRM_STATUSES,
  CRM_STATUS_BADGE,
  CRM_STATUS_LABELS,
  type CrmStatus,
} from "@/lib/crmDisplay";

const inputClass =
  "rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent";

// Sales → Customers (0.5.113, Customer Relations part 1): customers and
// prospects with search and filters; each opens its own page.
export default function CrmAccountsList({
  initial,
  counts,
  owners,
  canEdit,
  myId,
}: {
  initial: PaginatedResult<CrmAccountRow>;
  counts: Partial<Record<CrmStatus, number>>;
  owners: CrmOwnerOption[];
  canEdit: boolean;
  myId: number;
}) {
  const router = useAppRouter();
  const [creating, setCreating] = useState(false);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [orgType, setOrgType] = useState("");
  const [owner, setOwner] = useState("");

  useEffect(() => {
    const t = setTimeout(() => setSearch(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);

  const fetchPage = useCallback(
    async (page: number, pageSize: number) => {
      const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
      if (search) params.set("search", search);
      if (status) params.set("status", status);
      if (orgType) params.set("type", orgType);
      if (owner) params.set("owner", owner);
      const res = await fetch(`/api/crm/accounts?${params}`);
      if (!res.ok) throw new Error("fetch failed");
      const data = await res.json();
      return { rows: data.accounts as CrmAccountRow[], total: data.total as number };
    },
    [search, status, orgType, owner]
  );

  const filterKey = `${search}|${status}|${orgType}|${owner}`;
  const { pageItems, page, setPage, totalPages, totalCount, loading, error } = useServerPagination(initial, fetchPage, {
    resetKey: filterKey,
  });
  const filtered = filterKey !== "|||";
  const allCount = CRM_STATUSES.reduce((sum, s) => sum + (counts[s] ?? 0), 0);

  return (
    <div>
      <PageHeader label="SALES" title={`Customers (${allCount})`}>
        <Link href="/sales/dashboard" className="text-xs text-accent dark:text-blue-300 hover:underline shrink-0">
          Dashboard →
        </Link>
        {canEdit && (
          <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
            {/* 0.5.119: the lists the team already keeps, in one go (and their people). */}
            <ImportButton type="crm_accounts" />
            <ImportButton type="crm_contacts" label="Import people" />
            <span className="btn-glow inline-block">
              <button onClick={() => setCreating(true)} className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium">
                + New customer
              </button>
            </span>
          </div>
        )}
      </PageHeader>

      <div className="flex flex-wrap gap-2 mb-3">
        <StatusChip label="All" count={allCount} active={status === ""} onClick={() => setStatus("")} />
        {CRM_STATUSES.map((s) => (
          <StatusChip
            key={s}
            label={CRM_STATUS_LABELS[s]}
            count={counts[s] ?? 0}
            active={status === s}
            onClick={() => setStatus(status === s ? "" : s)}
          />
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="relative flex-1 min-w-[220px]">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-black/30 dark:text-white/30" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by name, person, email or country"
            aria-label="Search customers"
            className={`${inputClass} w-full pl-9`}
          />
        </div>
        <select className={inputClass} value={orgType} onChange={(e) => setOrgType(e.target.value)} aria-label="Type">
          <option value="">Any type</option>
          {CRM_ORG_TYPES.map((t) => (
            <option key={t} value={t}>
              {CRM_ORG_TYPE_LABELS[t]}
            </option>
          ))}
        </select>
        <select className={inputClass} value={owner} onChange={(e) => setOwner(e.target.value)} aria-label="Owner">
          <option value="">Any owner</option>
          <option value={String(myId)}>Mine</option>
          {owners
            .filter((o) => o.id !== myId)
            .map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
        </select>
      </div>

      {error && <p className="text-sm text-red-600 dark:text-red-400 mb-3">{error}</p>}

      <div className="rounded-2xl border border-black/5 dark:border-white/10 overflow-x-auto bg-white dark:bg-neutral-900">
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase tracking-wide text-black/40 dark:text-white/40">
            <tr>
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Owner</th>
              <th className="px-4 py-3">Main contact</th>
              <th className="px-4 py-3">Country</th>
              <th className="px-4 py-3">Accounting</th>
            </tr>
          </thead>
          <tbody className={loading ? "opacity-60" : ""}>
            {pageItems.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-black/50 dark:text-white/50">
                  {filtered ? "Nothing matches these filters." : "No customers yet."}
                </td>
              </tr>
            )}
            {pageItems.map((a) => (
              <tr key={a.id} className="border-t border-black/5 dark:border-white/10 align-top">
                <td className="px-4 py-3">
                  <Link href={`/sales/customers/${a.id}`} className="font-medium text-accent dark:text-blue-300 hover:underline">
                    {a.name}
                  </Link>
                  <div className="text-xs text-black/50 dark:text-white/50">{CRM_ORG_TYPE_LABELS[a.org_type]}</div>
                </td>
                <td className="px-4 py-3">
                  <span className={`px-2 py-0.5 rounded-full text-xs whitespace-nowrap ${CRM_STATUS_BADGE[a.status]}`}>
                    {CRM_STATUS_LABELS[a.status]}
                  </span>
                </td>
                <td className="px-4 py-3">{a.owner_name ?? <span className="text-black/40 dark:text-white/40">No owner</span>}</td>
                <td className="px-4 py-3">
                  {a.primary_contact ?? <span className="text-black/40 dark:text-white/40">—</span>}
                  {a.contact_count > 1 && <span className="text-xs text-black/40 dark:text-white/40"> +{a.contact_count - 1}</span>}
                </td>
                <td className="px-4 py-3 text-black/60 dark:text-white/60">{a.country || "—"}</td>
                <td className="px-4 py-3 text-xs whitespace-nowrap">
                  {a.in_accounting ? (
                    <span className="text-green-700 dark:text-green-300">In Accounting</span>
                  ) : (
                    <span className="text-black/40 dark:text-white/40">Not yet</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <PaginationControls page={page} totalPages={totalPages} onChange={setPage} loading={loading} />
      {filtered && totalCount > 0 && (
        <p className="text-xs text-black/40 dark:text-white/40 mt-2">
          {totalCount} match{totalCount === 1 ? "" : "es"}
        </p>
      )}

      <AnimatePresence>
        {creating && (
          <CrmAccountFormModal
            owners={owners}
            defaultOwnerId={myId}
            onClose={() => setCreating(false)}
            onSaved={(account) => {
              setCreating(false);
              // Straight to its page, to add the people there.
              router.push(`/sales/customers/${account.id}`, "Customer added");
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

function StatusChip({ label, count, active, onClick }: { label: string; count: number; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`px-3 py-1 rounded-full text-xs border transition-colors ${
        active
          ? "border-accent bg-accent/10 text-accent dark:text-blue-300"
          : "border-black/10 dark:border-white/10 text-black/60 dark:text-white/60 hover:bg-black/[0.03] dark:hover:bg-white/5"
      }`}
    >
      {label} <span className="tabular-nums opacity-70">{count}</span>
    </button>
  );
}
