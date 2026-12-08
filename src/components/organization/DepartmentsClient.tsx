"use client";

import { useCallback, useState } from "react";
import { useAppRouter } from "@/components/useAppRouter";
import ConfirmModal from "@/components/ConfirmModal";
import DepartmentFormModal from "@/components/organization/DepartmentFormModal";
import { PaginationControls, useServerPagination } from "@/components/Pagination";
import type { PaginatedResult } from "@/lib/pagination";
import type { DepartmentRow } from "@/lib/orgDisplay";
import { MODULE_LABELS, MODULE_LEVEL_LABELS } from "@/lib/orgModulesDisplay";
import { AnimatePresence } from "motion/react";

export default function DepartmentsClient({
  initial,
  users,
  isSuperAdmin = false,
}: {
  initial: PaginatedResult<DepartmentRow>;
  users: { id: number; username: string }[];
  isSuperAdmin?: boolean;
}) {
  const router = useAppRouter();

  const fetchPage = useCallback(async (page: number, pageSize: number) => {
    const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    const res = await fetch(`/api/org/departments?${params}`);
    if (!res.ok) throw new Error("fetch failed");
    const data = await res.json();
    return { rows: data.departments as DepartmentRow[], total: data.total as number };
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
  const [showCreate, setShowCreate] = useState(false);
  const [editing, setEditing] = useState<DepartmentRow | null>(null);
  const [deleting, setDeleting] = useState<DepartmentRow | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function afterChange() {
    setShowCreate(false);
    setEditing(null);
    router.refresh("Department saved");
  }

  async function handleDelete() {
    if (!deleting) return;
    setWorking(true);
    setError(null);
    try {
      const res = await fetch(`/api/org/departments/${deleting.id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Failed to delete");
        return;
      }
      setDeleting(null);
      router.refresh("Department deleted", "neutral");
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setWorking(false);
    }
  }

  return (
    <div>
      <div className="flex justify-between items-center gap-3 mb-3">
        <p className="text-xs text-black/50 dark:text-white/50">
          Each department has one Manager and can have a Director (who may oversee several). Naming them sets their job
          title.
        </p>
        <span className="btn-glow inline-block shrink-0">
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium"
          >
            + New department
          </button>
        </span>
      </div>
      {error && <p className="text-sm text-red-600 dark:text-red-400 mb-3">{error}</p>}
      {fetchError && <p className="text-sm text-red-600 dark:text-red-400 mb-3">{fetchError}</p>}

      {totalCount === 0 ? (
        <p className="text-sm text-black/50 dark:text-white/50">No departments yet.</p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="text-left text-xs text-black/40 dark:text-white/40 border-b border-black/5 dark:border-white/10">
                  <th className="py-2 pr-4 font-medium">Department</th>
                  <th className="py-2 pr-4 font-medium">Manager</th>
                  <th className="py-2 pr-4 font-medium">Director</th>
                  <th className="py-2 pr-4 font-medium">People</th>
                  <th className="py-2 pr-4 font-medium">Modules visible to plain users</th>
                  <th className="py-2 font-medium" />
                </tr>
              </thead>
              <tbody>
                {pageItems.map((d) => (
                  <tr key={d.id} className="border-b border-black/5 dark:border-white/10 last:border-b-0 align-top">
                    <td className="py-2 pr-4">
                      <div className="font-medium">{d.name}</div>
                      {d.description && (
                        <div className="text-xs text-black/40 dark:text-white/40 line-clamp-2">{d.description}</div>
                      )}
                    </td>
                    <td className="py-2 pr-4 text-black/60 dark:text-white/60">{d.manager_username ?? "—"}</td>
                    <td className="py-2 pr-4 text-black/60 dark:text-white/60">{d.director_username ?? "—"}</td>
                    <td className="py-2 pr-4 text-black/60 dark:text-white/60">{d.member_count}</td>
                    <td className="py-2 pr-4 text-black/60 dark:text-white/60">
                      {d.module_keys.length > 0
                        ? d.module_keys
                            .map((k) => `${MODULE_LABELS[k]}${d.module_levels?.[k] && d.module_levels[k] !== "view" ? ` (${MODULE_LEVEL_LABELS[d.module_levels[k]!].toLowerCase()})` : ""}`)
                            .join(", ")
                        : "—"}
                    </td>
                    <td className="py-2 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setEditing(d)}
                        className="text-xs text-accent dark:text-blue-300 hover:underline mr-3"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleting(d)}
                        className="text-xs text-red-600 dark:text-red-400 hover:underline"
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PaginationControls page={page} totalPages={totalPages} onChange={setPage} loading={loading} />
        </>
      )}

      <AnimatePresence>
        {showCreate && <DepartmentFormModal users={users} isSuperAdmin={isSuperAdmin} onClose={() => setShowCreate(false)} onSaved={afterChange} />}
      </AnimatePresence>
      <AnimatePresence>
        {editing && (
          <DepartmentFormModal department={editing} users={users} isSuperAdmin={isSuperAdmin} onClose={() => setEditing(null)} onSaved={afterChange} />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {deleting && (
          <ConfirmModal
            title="Delete department"
            message={`Delete ${deleting.name}? ${
              deleting.member_count > 0
                ? `${deleting.member_count} ${deleting.member_count === 1 ? "person" : "people"} will be left without a department. `
                : ""
            }${
              deleting.manager_username || deleting.director_username
                ? "Its Manager/Director will lose that job title (they keep their other details)."
                : ""
            }`}
            confirmLabel="Delete"
            loading={working}
            error={error}
            onConfirm={handleDelete}
            onCancel={() => setDeleting(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
