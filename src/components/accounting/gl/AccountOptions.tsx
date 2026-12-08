"use client";

import { GL_ACCOUNT_TYPES, GL_ACCOUNT_TYPE_LABELS, type GlAccountRow } from "@/lib/gl/glDisplay";

// The <option>s for choosing a postable account, grouped by type
// ("1110 Bank — main account" under Assets). Group headings never take
// postings, so they aren't offered. Inactive accounts only when asked (a
// filter over past entries); never for posting.
export function AccountOptions({ accounts, includeInactive = false }: { accounts: GlAccountRow[]; includeInactive?: boolean }) {
  return (
    <>
      {GL_ACCOUNT_TYPES.map((type) => {
        const options = accounts.filter((a) => a.account_type === type && !a.is_group && (includeInactive || a.is_active));
        if (options.length === 0) return null;
        return (
          <optgroup key={type} label={GL_ACCOUNT_TYPE_LABELS[type]}>
            {options.map((a) => (
              <option key={a.id} value={a.id}>
                {a.code} {a.name}
                {a.is_active ? "" : " (inactive)"}
              </option>
            ))}
          </optgroup>
        );
      })}
    </>
  );
}
