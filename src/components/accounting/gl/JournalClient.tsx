"use client";

import { useCallback, useState } from "react";
import { AnimatePresence } from "motion/react";
import { useAppRouter } from "@/components/useAppRouter";
import { PaginationControls, useServerPagination } from "@/components/Pagination";
import { HudFrameButton } from "@/components/hud/HudFrame";
import JournalEntryFormModal from "@/components/accounting/gl/JournalEntryFormModal";
import JournalEntryDetailModal from "@/components/accounting/gl/JournalEntryDetailModal";
import { AccountOptions } from "@/components/accounting/gl/AccountOptions";
import type { PaginatedResult } from "@/lib/pagination";
import { entryNumber, formatBase, sourceRef, type GlAccountRow, type GlEntryRow } from "@/lib/gl/glDisplay";
import { formatMoney } from "@/lib/procurementDisplay";

const FILTER = "rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-1.5 text-sm dark:[color-scheme:dark]";

// The journal, newest first, filtered by date and account (0.5.43).
export default function JournalClient({
  initial,
  accounts,
  baseCurrency,
  currencies,
  today,
  isSuperAdmin,
}: {
  initial: PaginatedResult<GlEntryRow>;
  accounts: GlAccountRow[];
  baseCurrency: string;
  currencies: string[];
  today: string;
  isSuperAdmin: boolean;
}) {
  const router = useAppRouter();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [accountId, setAccountId] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [openId, setOpenId] = useState<number | null>(null);

  const fetchPage = useCallback(
    async (page: number, pageSize: number) => {
      const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      if (accountId) params.set("accountId", accountId);
      const res = await fetch(`/api/gl/entries?${params}`);
      if (!res.ok) throw new Error("fetch failed");
      const data = await res.json();
      return { rows: data.entries as GlEntryRow[], total: data.total as number };
    },
    [from, to, accountId]
  );

  const { pageItems, page, setPage, totalPages, totalCount, loading, error } = useServerPagination(initial, fetchPage, {
    resetKey: `${from}|${to}|${accountId}`,
  });
  const filtered = from !== "" || to !== "" || accountId !== "";

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
        <div className="flex flex-wrap items-end gap-2 text-xs">
          <label className="space-y-1">
            <span className="block text-black/50 dark:text-white/50">From</span>
            <input type="date" className={FILTER} value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="space-y-1">
            <span className="block text-black/50 dark:text-white/50">To</span>
            <input type="date" className={FILTER} value={to} onChange={(e) => setTo(e.target.value)} />
          </label>
          <label className="space-y-1">
            <span className="block text-black/50 dark:text-white/50">Account</span>
            <select className={`${FILTER} max-w-[16rem]`} value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              <option value="">All accounts</option>
              <AccountOptions accounts={accounts} includeInactive />
            </select>
          </label>
          {filtered && (
            <button
              type="button"
              onClick={() => {
                setFrom("");
                setTo("");
                setAccountId("");
              }}
              className="text-accent hover:underline pb-2"
            >
              Clear
            </button>
          )}
        </div>
        {isSuperAdmin && (
          <span className="btn-glow inline-block">
            <button onClick={() => setShowCreate(true)} className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium">
              + Manual entry
            </button>
          </span>
        )}
      </div>

      {error && <p className="text-sm text-red-600 dark:text-red-400 mb-4">{error}</p>}

      {totalCount === 0 ? (
        <p className="text-sm text-black/50 dark:text-white/50">
          {filtered ? "No entries match these filters." : "Nothing has been posted yet."}
        </p>
      ) : (
        <div className="space-y-2">
          {pageItems.map((e) => (
            <HudFrameButton
              key={e.id}
              type="button"
              corners="tl-br"
              onClick={() => setOpenId(e.id)}
              className="w-full text-left flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl p-4 hover:border-accent/40"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 mb-1">
                  <span className="font-mono text-xs text-black/50 dark:text-white/50">{entryNumber(e.id)}</span>
                  <span className="text-[10px] font-semibold uppercase tracking-wide rounded-full px-2 py-0.5 bg-black/5 dark:bg-white/10 text-black/50 dark:text-white/50">
                    {sourceRef(e.source_type, e.source_id)}
                  </span>
                  {e.reversed_by_entry_id !== null && (
                    <span className="text-[10px] font-semibold uppercase tracking-wide rounded-full px-2 py-0.5 bg-amber-500/10 text-amber-700 dark:text-amber-300">
                      Reversed by {entryNumber(e.reversed_by_entry_id)}
                    </span>
                  )}
                </div>
                <div className="text-sm font-medium truncate">{e.description || "No description"}</div>
                <div className="text-xs text-black/50 dark:text-white/50">
                  {e.entry_date} · {e.line_count} lines · by {e.created_by_username || "the system"}
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-sm font-medium">{formatMoney(e.total, e.currency)}</div>
                {e.currency !== baseCurrency && (
                  <div className="text-xs text-black/50 dark:text-white/50">{formatBase(e.total_base, baseCurrency)}</div>
                )}
              </div>
            </HudFrameButton>
          ))}
        </div>
      )}
      <PaginationControls page={page} totalPages={totalPages} onChange={setPage} loading={loading} />

      <AnimatePresence>
        {showCreate && (
          <JournalEntryFormModal
            accounts={accounts}
            baseCurrency={baseCurrency}
            currencies={currencies}
            today={today}
            onClose={() => setShowCreate(false)}
            onSaved={() => {
              setShowCreate(false);
              router.refresh("Entry posted");
            }}
          />
        )}
        {openId !== null && (
          <JournalEntryDetailModal
            entryId={openId}
            baseCurrency={baseCurrency}
            today={today}
            isSuperAdmin={isSuperAdmin}
            onClose={() => setOpenId(null)}
            onOpenEntry={setOpenId}
            onReversed={() => {
              setOpenId(null);
              router.refresh("Entry reversed");
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
