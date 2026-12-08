"use client";

import { useCallback, useMemo, useState } from "react";
import { useAppRouter } from "@/components/useAppRouter";
import ConfirmModal from "@/components/ConfirmModal";
import CapitalEntryFormModal from "@/components/accounting/CapitalEntryFormModal";
import type { CapitalEntryRow } from "@/lib/capital";
import type { PaginatedResult } from "@/lib/pagination";
import { CAPITAL_SOURCE_BADGE_CLASS, CAPITAL_SOURCE_LABELS } from "@/lib/capitalDisplay";
import { formatMoney } from "@/lib/procurementDisplay";
import { sumBlendedByDate, type ExchangeRateSnapshot } from "@/lib/currencyDisplay";
import { HudFrame } from "@/components/hud/HudFrame";
import { PaginationControls, useServerPagination } from "@/components/Pagination";
import { AnimatePresence } from "motion/react";
import type { BankAccountOption } from "@/lib/financialAccounts";

export default function CapitalLedgerClient({
  entries,
  initialPage,
  baseCurrency,
  exchangeRateSnapshot,
  bankAccounts,
  isAdmin,
}: {
  // Full, unpaginated list — totalsByCurrency/blendedTotal below are
  // computed from this, not from whatever's currently on-page.
  entries: CapitalEntryRow[];
  // Server-paginated slice backing the row list itself.
  initialPage: PaginatedResult<CapitalEntryRow>;
  baseCurrency: string;
  exchangeRateSnapshot: ExchangeRateSnapshot;
  // 0.5.64: the bank and cash accounts its forms offer.
  bankAccounts: BankAccountOption[];
  isAdmin: boolean;
}) {
  const router = useAppRouter();
  const [showCreate, setShowCreate] = useState(false);
  // Keeps the row it was opened for (0.4.67) — see TransactionsListClient.
  const [deletingEntry, setDeletingEntry] = useState<CapitalEntryRow | null>(null);
  const deletingId = deletingEntry?.id ?? null;
  const [working, setWorking] = useState(false);
  // Why the delete failed, shown in the confirm dialog.
  const [error, setError] = useState<string | null>(null);

  const totalsByCurrency = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of entries) {
      map.set(e.currency, (map.get(e.currency) ?? 0) + parseFloat(e.amount));
    }
    return Array.from(map.entries());
  }, [entries]);

  // Blends per-entry, each using the rate in effect for its own date.
  const blendedTotal = useMemo(() => {
    if (totalsByCurrency.length < 2) return null;
    return sumBlendedByDate(
      entries.map((e) => ({ currency: e.currency, amount: parseFloat(e.amount), date: e.date })),
      baseCurrency,
      exchangeRateSnapshot
    );
  }, [totalsByCurrency, entries, baseCurrency, exchangeRateSnapshot]);

  async function handleDelete() {
    if (deletingId === null) return;
    setWorking(true);
    setError(null);
    try {
      const res = await fetch(`/api/capital/${deletingId}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Failed to delete capital entry");
        return;
      }
      setDeletingEntry(null);
      router.refresh("Capital entry deleted", "neutral");
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setWorking(false);
    }
  }


  const fetchPage = useCallback(async (page: number, pageSize: number) => {
    const res = await fetch(`/api/capital?page=${page}&pageSize=${pageSize}`);
    if (!res.ok) throw new Error("fetch failed");
    const data = await res.json();
    return { rows: data.entries as CapitalEntryRow[], total: data.total as number };
  }, []);

  const { pageItems, page, setPage, totalPages, loading, error: pageError } = useServerPagination(initialPage, fetchPage);

  return (
    <div>
      {pageError && <p className="text-sm text-red-600 dark:text-red-400 mb-4">{pageError}</p>}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
        <div className="flex flex-wrap gap-4">
          {totalsByCurrency.map(([currency, total]) => (
            <HudFrame
              key={currency}
              corners="all"
              className="bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl px-4 py-2"
            >
              <div className="text-xs text-black/40 dark:text-white/40 uppercase tracking-wide">{currency}</div>
              <div className="text-sm font-medium">{formatMoney(total, currency)}</div>
            </HudFrame>
          ))}
          {blendedTotal && (
            <HudFrame corners="all" className="bg-accent/5 dark:bg-accent/10 border border-accent/20 rounded-xl px-4 py-2">
              <div className="text-xs text-accent uppercase tracking-wide">Blended ({baseCurrency})</div>
              <div className="text-sm font-medium">
                {formatMoney(blendedTotal.total, baseCurrency)}
                {blendedTotal.excludedCurrencies.length > 0 && (
                  <span className="text-black/40 dark:text-white/40 font-normal">
                    {" "}
                    · {blendedTotal.excludedCurrencies.join(", ")} excluded — no rate set
                  </span>
                )}
              </div>
            </HudFrame>
          )}
        </div>
        {isAdmin && (
          <span className="btn-glow shrink-0 inline-block">
            <button onClick={() => setShowCreate(true)} className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium">
              + Add Entry
            </button>
          </span>
        )}
      </div>

      {entries.length === 0 ? (
        <p className="text-sm text-black/50 dark:text-white/50">No capital entries yet.</p>
      ) : (
        <div className="space-y-2">
          {pageItems.map((e) => (
            <HudFrame
              key={e.id}
              corners="tl-br"
              className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl p-4"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2 mb-1">
                  <span
                    className={`shrink-0 inline-block text-[10px] font-semibold uppercase tracking-wide rounded-full px-2 py-0.5 ${CAPITAL_SOURCE_BADGE_CLASS[e.source]}`}
                  >
                    {CAPITAL_SOURCE_LABELS[e.source]}
                  </span>
                  <span className="min-w-0 truncate text-sm font-medium">
                    {e.description || "—"}
                    {e.financial_account_name ? (
                      <span className="font-normal text-black/50 dark:text-white/50"> · into {e.financial_account_name}</span>
                    ) : null}
                  </span>
                </div>
                <div className="text-xs text-black/50 dark:text-white/50 truncate">{e.date}</div>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <span className="text-sm font-medium">{formatMoney(e.amount, e.currency)}</span>
                {isAdmin && (
                  <button onClick={() => setDeletingEntry(e)} className="text-xs text-red-600 dark:text-red-400 hover:underline">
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
          <CapitalEntryFormModal
            bankAccounts={bankAccounts}
            onClose={() => setShowCreate(false)}
            onSaved={() => {
              setShowCreate(false);
              router.refresh("Capital entry added");
            }}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {deletingEntry && (
          <ConfirmModal
            title="Delete capital entry"
            message={`Delete "${deletingEntry.description || "this entry"}"?`}
            confirmLabel="Delete"
            loading={working}
            error={error}
            onConfirm={handleDelete}
            onCancel={() => setDeletingEntry(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
