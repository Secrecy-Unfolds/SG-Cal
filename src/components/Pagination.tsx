"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { PaginatedResult } from "@/lib/pagination";

// Cross-cutting/platform's "Pagination" item — v2 shipped client-side
// (2026-09-18), server-side pagination built v4 (2026-09-29,
// docs/structural-fixes.md). `usePagination` below is the original
// client-side hook, kept only for any list not yet migrated to
// `useServerPagination` — once every list converts, this can go.

export { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";

// `resetKey` is optional — pass something that changes when a search/
// filter changes (e.g. the search query string) so the page snaps back to
// 1 instead of potentially landing on an empty page. Omit it for lists
// with no filtering.
export function usePagination<T>(items: T[], pageSize: number = DEFAULT_PAGE_SIZE, resetKey?: unknown) {
  const [page, setPage] = useState(1);
  const prevResetKey = useRef(resetKey);

  useEffect(() => {
    if (resetKey !== prevResetKey.current) {
      prevResetKey.current = resetKey;
      setPage(1);
    }
  }, [resetKey]);

  const totalPages = Math.max(1, Math.ceil(items.length / pageSize));
  const currentPage = Math.min(Math.max(1, page), totalPages);

  const pageItems = useMemo(
    () => items.slice((currentPage - 1) * pageSize, currentPage * pageSize),
    [items, currentPage, pageSize]
  );

  return { pageItems, page: currentPage, setPage, totalPages, totalCount: items.length };
}

// Server-paginated replacement for usePagination — `initial` is the server
// component's own listX(1, DEFAULT_PAGE_SIZE) result (no client fetch for
// page 1); `fetchPage` hits whichever API route backs this list, adapting
// its specific JSON envelope into {rows, total}. `resetKey` works exactly
// like usePagination's — pass a filter/search value that changes when the
// filter does, and page 1 gets re-fetched (not just re-sliced, since the
// filtered set now lives in the database, not memory).
export function useServerPagination<T>(
  initial: PaginatedResult<T>,
  fetchPage: (page: number, pageSize: number) => Promise<PaginatedResult<T>>,
  options?: { pageSize?: number; resetKey?: unknown }
) {
  const pageSize = options?.pageSize ?? DEFAULT_PAGE_SIZE;
  const [page, setPageState] = useState(1);
  const [data, setData] = useState(initial);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const prevResetKey = useRef(options?.resetKey);
  const prevInitial = useRef(initial);

  // The server component re-fetches page 1 on every request, so a fresh
  // `initial` reference means the page was reloaded — most commonly via
  // `router.refresh()` after a create/edit/delete, a pattern used
  // throughout this codebase's list components. Without this, the state
  // captured by `useState(initial)` at mount would go stale forever, since
  // React only reads that initializer once.
  useEffect(() => {
    if (initial !== prevInitial.current) {
      prevInitial.current = initial;
      setData(initial);
      setPageState(1);
    }
  }, [initial]);

  async function goTo(nextPage: number) {
    setLoading(true);
    setError(null);
    try {
      const result = await fetchPage(nextPage, pageSize);
      setData(result);
      setPageState(nextPage);
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (options?.resetKey !== prevResetKey.current) {
      prevResetKey.current = options?.resetKey;
      goTo(1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options?.resetKey]);

  const totalPages = Math.max(1, Math.ceil(data.total / pageSize));

  return {
    pageItems: data.rows,
    page,
    setPage: goTo,
    totalPages,
    totalCount: data.total,
    loading,
    error,
  };
}

export function PaginationControls({
  page,
  totalPages,
  onChange,
  loading = false,
}: {
  page: number;
  totalPages: number;
  onChange: (page: number) => void;
  loading?: boolean;
}) {
  if (totalPages <= 1) return null;
  return (
    <div className="flex items-center justify-between gap-3 pt-3 mt-3 border-t border-black/5 dark:border-white/10">
      <button
        type="button"
        onClick={() => onChange(page - 1)}
        disabled={page <= 1 || loading}
        className="text-xs rounded-lg border border-black/10 dark:border-white/10 px-3 py-1.5 hover:bg-black/[0.03] dark:hover:bg-white/5 disabled:opacity-40"
      >
        ← Prev
      </button>
      <span className="text-xs text-black/40 dark:text-white/40">
        Page {page} of {totalPages}
        {loading ? " · loading…" : ""}
      </span>
      <button
        type="button"
        onClick={() => onChange(page + 1)}
        disabled={page >= totalPages || loading}
        className="text-xs rounded-lg border border-black/10 dark:border-white/10 px-3 py-1.5 hover:bg-black/[0.03] dark:hover:bg-white/5 disabled:opacity-40"
      >
        Next →
      </button>
    </div>
  );
}
