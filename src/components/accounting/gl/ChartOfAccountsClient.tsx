"use client";

import { useMemo, useState } from "react";
import { AnimatePresence } from "motion/react";
import { Search } from "lucide-react";
import { useAppRouter } from "@/components/useAppRouter";
import ConfirmModal from "@/components/ConfirmModal";
import AccountFormModal from "@/components/accounting/gl/AccountFormModal";
import { GL_ACCOUNT_TYPE_LABELS, type GlAccountRow } from "@/lib/gl/glDisplay";

// The chart of accounts as a tree (0.5.43). The Super Admin adds, edits,
// deactivates and deletes; everyone else reads.
export default function ChartOfAccountsClient({ accounts, isSuperAdmin }: { accounts: GlAccountRow[]; isSuperAdmin: boolean }) {
  const router = useAppRouter();
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<GlAccountRow | "new" | null>(null);
  const [deleting, setDeleting] = useState<GlAccountRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Depth from the parent chain, for indenting.
  const depth = useMemo(() => {
    const byId = new Map(accounts.map((a) => [a.id, a]));
    const out = new Map<number, number>();
    for (const a of accounts) {
      let d = 0;
      let p = a.parent_id;
      while (p !== null && d < 10) {
        d++;
        p = byId.get(p)?.parent_id ?? null;
      }
      out.set(a.id, d);
    }
    return out;
  }, [accounts]);

  const query = search.trim().toLowerCase();
  const shown = query
    ? accounts.filter((a) => a.code.includes(query) || a.name.toLowerCase().includes(query))
    : accounts;

  async function handleDelete() {
    if (!deleting) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/gl/accounts/${deleting.id}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Failed to delete the account");
        return;
      }
      setDeleting(null);
      router.refresh("Account deleted");
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="relative w-full max-w-xs">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-black/30 dark:text-white/30 pointer-events-none" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Find by code or name…"
            aria-label="Find an account"
            className="w-full pl-9 pr-3 py-2 text-sm bg-white dark:bg-neutral-900 rounded-lg border border-black/10 dark:border-white/10 outline-none focus:border-accent/50"
          />
        </div>
        {isSuperAdmin && (
          <span className="btn-glow inline-block">
            <button onClick={() => setEditing("new")} className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium">
              + Account
            </button>
          </span>
        )}
      </div>

      <div className="bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-[10px] font-mono uppercase tracking-wide text-black/40 dark:text-white/40 text-left">
              <th className="px-4 py-2 font-normal w-20">Code</th>
              <th className="px-4 py-2 font-normal">Account</th>
              <th className="px-4 py-2 font-normal hidden sm:table-cell">Type</th>
              {isSuperAdmin && <th className="px-4 py-2 font-normal text-right">Actions</th>}
            </tr>
          </thead>
          <tbody>
            {shown.map((a) => (
              <tr
                key={a.id}
                className={`border-t border-black/5 dark:border-white/10 ${a.is_group ? "bg-black/[0.02] dark:bg-white/[0.03]" : ""} ${
                  a.is_active ? "" : "opacity-50"
                }`}
              >
                <td className="px-4 py-2 font-mono text-xs">{a.code}</td>
                <td className="px-4 py-2">
                  <div className="flex flex-wrap items-center gap-2" style={{ paddingLeft: query ? 0 : (depth.get(a.id) ?? 0) * 16 }}>
                    <span className={a.is_group ? "font-semibold uppercase tracking-wide text-xs" : ""}>{a.name}</span>
                    {a.system_key && (
                      <span
                        title="Automatic postings use this account, so it stays active"
                        className="text-[10px] uppercase tracking-wide rounded-full px-2 py-0.5 bg-accent/10 text-accent dark:text-blue-300"
                      >
                        System
                      </span>
                    )}
                    {!a.is_active && (
                      <span className="text-[10px] uppercase tracking-wide rounded-full px-2 py-0.5 bg-black/5 dark:bg-white/10">Inactive</span>
                    )}
                  </div>
                  {a.description && <div className="text-xs text-black/50 dark:text-white/50" style={{ paddingLeft: query ? 0 : (depth.get(a.id) ?? 0) * 16 }}>{a.description}</div>}
                </td>
                <td className="px-4 py-2 text-xs text-black/50 dark:text-white/50 hidden sm:table-cell">
                  {a.is_group ? "Group" : GL_ACCOUNT_TYPE_LABELS[a.account_type]}
                </td>
                {isSuperAdmin && (
                  <td className="px-4 py-2 text-right whitespace-nowrap">
                    <button type="button" onClick={() => setEditing(a)} className="text-xs text-accent hover:underline">
                      Edit
                    </button>
                    {!a.is_group && !a.system_key && !a.has_postings && (
                      <button
                        type="button"
                        onClick={() => {
                          setError(null);
                          setDeleting(a);
                        }}
                        className="ml-3 text-xs text-red-600 dark:text-red-400 hover:underline"
                      >
                        Delete
                      </button>
                    )}
                  </td>
                )}
              </tr>
            ))}
            {shown.length === 0 && (
              <tr>
                <td colSpan={isSuperAdmin ? 4 : 3} className="px-4 py-6 text-center text-sm text-black/50 dark:text-white/50">
                  No accounts match &ldquo;{search}&rdquo;.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <AnimatePresence>
        {editing !== null && (
          <AccountFormModal
            account={editing === "new" ? null : editing}
            groups={accounts.filter((a) => a.is_group)}
            onClose={() => setEditing(null)}
            onSaved={(message) => {
              setEditing(null);
              router.refresh(message);
            }}
          />
        )}
        {deleting && (
          <ConfirmModal
            title="Delete account"
            message={`Delete ${deleting.code} ${deleting.name}? Nothing has been posted to it.`}
            confirmLabel="Delete"
            loading={busy}
            error={error}
            onConfirm={handleDelete}
            onCancel={() => setDeleting(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
