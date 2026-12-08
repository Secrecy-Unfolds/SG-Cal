"use client";

import { useEffect } from "react";
import type { BankAccountOption } from "@/lib/financialAccounts";
import { FINANCIAL_ACCOUNT_TYPE_LABELS } from "@/lib/accountingDisplay";

const optionClass = "bg-white text-ink dark:bg-neutral-900 dark:text-neutral-100";

// "Paid from / into" (0.5.63): the bank or cash account money moves through,
// so it posts to that account's ledger account and shows on Accounting →
// Accounts. Only accounts in the record's currency are offered (an account
// holds one currency); "" = none, which posts to "Bank — main". A chosen
// account that no longer fits (the currency changed) is cleared.
export default function BankAccountSelect({
  accounts,
  currency,
  value,
  onChange,
  className,
}: {
  accounts: BankAccountOption[];
  currency: string;
  value: string;
  onChange: (value: string) => void;
  className?: string;
}) {
  const code = currency.trim().toUpperCase();
  const fitting = accounts.filter((a) => a.currency.toUpperCase() === code);

  useEffect(() => {
    if (value && !fitting.some((a) => String(a.id) === value)) onChange("");
  }, [value, fitting, onChange]);

  return (
    <select className={className} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="" className={optionClass}>
        {fitting.length === 0 ? `No ${code || "matching"} bank or cash account (Bank — main)` : "Not chosen (Bank — main)"}
      </option>
      {fitting.map((a) => (
        <option key={a.id} value={String(a.id)} className={optionClass}>
          {a.name} ({FINANCIAL_ACCOUNT_TYPE_LABELS[a.account_type]})
        </option>
      ))}
    </select>
  );
}

// The picker's value as a request body's financialAccountId.
export function bankAccountIdOf(value: string): number | null {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}
