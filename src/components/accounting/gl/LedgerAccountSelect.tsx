"use client";

import { useEffect, useState } from "react";
import type { GlAccountRow } from "@/lib/gl/glDisplay";

// The ledger account a transaction or a recurring item posts to (0.5.45,
// docs/erp-v6-roadmap.md "F4 build plan", slice 2): income accounts for
// income, expense accounts for an expense, active and postable only. The
// chart is read once per page load and shared by every form that asks.

let cached: Promise<GlAccountRow[]> | null = null;

function loadAccounts(): Promise<GlAccountRow[]> {
  if (!cached) {
    cached = fetch("/api/gl/accounts")
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error ?? "Couldn't load the ledger accounts");
        return body.accounts as GlAccountRow[];
      })
      .catch((err) => {
        cached = null; // let the next form try again
        throw err;
      });
  }
  return cached;
}

const optionClass = "bg-white text-ink dark:bg-neutral-900 dark:text-neutral-100";

export default function LedgerAccountSelect({
  type,
  value,
  onChange,
  className,
}: {
  type: "income" | "expense";
  value: number | null;
  onChange: (account: GlAccountRow | null) => void;
  className: string;
}) {
  const [accounts, setAccounts] = useState<GlAccountRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    loadAccounts()
      .then((rows) => live && setAccounts(rows))
      .catch((err: Error) => live && setError(err.message));
    return () => {
      live = false;
    };
  }, []);

  const options = (accounts ?? []).filter((a) => a.account_type === type && !a.is_group && a.is_active);
  // A saved choice that's no longer offered (made inactive since) stays
  // visible, so the form doesn't silently drop it.
  const current = value !== null ? (accounts ?? []).find((a) => a.id === value) ?? null : null;
  const showCurrent = current !== null && !options.some((a) => a.id === current.id);

  return (
    <div className="space-y-1">
      <label className="text-sm font-medium">Ledger account</label>
      <select
        className={className}
        value={value ?? ""}
        onChange={(e) => onChange((accounts ?? []).find((a) => a.id === Number(e.target.value)) ?? null)}
        disabled={accounts === null}
        required
      >
        <option value="" className={optionClass}>
          {accounts === null && !error ? "Loading accounts…" : "Choose an account"}
        </option>
        {showCurrent && current && (
          <option value={current.id} className={optionClass}>
            {current.code} {current.name} (inactive)
          </option>
        )}
        {options.map((a) => (
          <option key={a.id} value={a.id} className={optionClass}>
            {a.code} {a.name}
          </option>
        ))}
      </select>
      {error ? (
        <p className="text-xs text-red-600 dark:text-red-400">{error}</p>
      ) : (
        <p className="text-xs text-black/40 dark:text-white/40">Where it goes in the General Ledger.</p>
      )}
    </div>
  );
}
