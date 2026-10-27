// Client-safe (no server-only imports), same as orgModulesDisplay.ts. Each
// module page's own in-page tabs, defined once here so the page's FolderTabs
// and the Department sidebar (AppShell.tsx's DepartmentNav, which lists
// each tab as its own sidebar entry in place of the bare module link) can't
// drift apart. A tab is addressable as `<module href>?tab=<key>` — see
// components/useUrlTab.ts.
import type { ModuleKey } from "@/lib/orgModulesDisplay";

export type ModuleTab<K extends string = string> = {
  key: K;
  label: string;
  // Hidden from non-admin viewers (a department-module viewer gets the
  // module read-only, minus these) — both on the page and in the sidebar.
  adminOnly?: boolean;
  // A detail page opened from this tab's list (e.g. one Purchase Order)
  // keeps this tab highlighted in the sidebar — a path prefix.
  activeOn?: string;
};

export const HR_TABS = [
  { key: "users", label: "Employees", adminOnly: true },
  { key: "leave", label: "Leave Requests" },
  { key: "attendance", label: "Attendance" },
  { key: "holidays", label: "Public Holidays" },
] as const satisfies readonly ModuleTab[];
export type HrTab = (typeof HR_TABS)[number]["key"];

export const ACCOUNTING_TABS = [
  { key: "ledger", label: "Ledger" },
  { key: "payroll", label: "Payroll" },
  { key: "capital", label: "Capital" },
  { key: "statements", label: "Statements" },
  { key: "invoices", label: "Invoices" },
] as const satisfies readonly ModuleTab[];
export type AccountingTab = (typeof ACCOUNTING_TABS)[number]["key"];

export const PROCUREMENT_TABS = [
  { key: "products", label: "Products", activeOn: "/procurement/" },
  { key: "vendors", label: "Vendors" },
  { key: "orders", label: "Purchase Orders", activeOn: "/purchase-orders/" },
  { key: "requisitions", label: "Requisitions" },
] as const satisfies readonly ModuleTab[];
export type ProcurementTab = (typeof PROCUREMENT_TABS)[number]["key"];

export const SALES_TABS = [
  { key: "orders", label: "Sales Orders", activeOn: "/sales/orders/" },
  { key: "customers", label: "Customers" },
] as const satisfies readonly ModuleTab[];
export type SalesTab = (typeof SALES_TABS)[number]["key"];

export const MODULE_TABS: Record<ModuleKey, readonly ModuleTab[]> = {
  procurement: PROCUREMENT_TABS,
  inventory: [],
  accounting: ACCOUNTING_TABS,
  hr: HR_TABS,
  sales: SALES_TABS,
};

// Module sections that are their own page rather than a tab, listed in the
// sidebar ahead of the module's tabs. Named "Sales Dashboard", not just
// "Dashboard", since the Department's own "Dashboard" entry sits above it.
export const MODULE_EXTRA_PAGES: Partial<Record<ModuleKey, { key: string; label: string; href: string }[]>> = {
  sales: [{ key: "dashboard", label: "Sales Dashboard", href: "/sales/dashboard" }],
};

export function visibleModuleTabs<T extends ModuleTab>(tabs: readonly T[], isAdmin: boolean): T[] {
  return tabs.filter((t) => isAdmin || !t.adminOnly);
}
