// Client-safe Audit Trail constants/types — no server-only imports (this
// file exists so client components can use these without pulling in
// `pg` via lib/auditLog.ts).

export type { AuditEntityType } from "@/lib/auditLog";
import type { AuditEntityType } from "@/lib/auditLog";

export const ENTITY_TYPE_LABELS: Record<AuditEntityType, string> = {
  user: "User",
  accounting_transaction: "Accounting Transaction",
  financial_account: "Financial Account",
  payroll_run: "Payroll Run",
  employee_details: "Employee Details",
  gl_account: "Ledger Account",
  gl_category_map: "Ledger Category Mapping",
};

const FIELD_LABEL_OVERRIDES: Record<string, string> = {
  account_created: "Account created",
  created: "Created",
  deleted: "Deleted",
};

// "civil_id_expiry" -> "Civil Id Expiry" (a few overrides above for
// lifecycle markers that aren't real column names).
export function humanizeAuditField(field: string): string {
  if (FIELD_LABEL_OVERRIDES[field]) return FIELD_LABEL_OVERRIDES[field];
  return field
    .split("_")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}
