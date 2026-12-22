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
  // From the General Ledger, which is Admin-level only (0.5.50: the old
  // approximate statements are gone).
  { key: "statements", label: "Statements", adminOnly: true },
  { key: "invoices", label: "Invoices" },
  // What customers owe us and we owe vendors, by age (0.5.70, A4 part 2).
  // Admin-level, like Statements.
  { key: "owed", label: "Money owed", adminOnly: true },
  // The quarterly VAT return (0.5.76, A6 part 5). Admin-level, like Statements.
  { key: "vat", label: "VAT return", adminOnly: true },
  // Bank statements and reconciliation (0.5.77, A5). Admin-level.
  { key: "bank", label: "Bank", adminOnly: true },
  // Payment runs (0.5.91, A3): Admin-level in the sidebar; the page also
  // opens it for an accountant below Admin level (Approve on Accounting).
  { key: "payment-runs", label: "Payment runs", adminOnly: true },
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
  // 0.5.113: customers and prospects (Customer Relations); each one's page
  // keeps the tab highlighted.
  { key: "customers", label: "Customers", activeOn: "/sales/customers/" },
  // 0.5.114: the opportunity pipeline (board and list).
  { key: "pipeline", label: "Pipeline", activeOn: "/sales/opportunities/" },
  // 0.5.115: open customer follow-ups.
  { key: "followups", label: "Follow-ups" },
  // 0.5.121: exhibitions, conferences, demo days and campaigns, and their leads.
  { key: "events", label: "Events", activeOn: "/sales/events/" },
  // 0.5.124: commission agents and referral partners, and their commission.
  { key: "partners", label: "Partners" },
] as const satisfies readonly ModuleTab[];
export type SalesTab = (typeof SALES_TABS)[number]["key"];

// Investor & Government Relations (0.5.100). Each kind's detail page keeps
// its tab highlighted.
export const RELATIONS_TABS = [
  { key: "investors", label: "Investors", activeOn: "/relations/investors/" },
  // 0.5.102: funding rounds and each investor's way through one.
  { key: "rounds", label: "Funding rounds", activeOn: "/relations/rounds/" },
  { key: "government", label: "Government bodies", activeOn: "/relations/government/" },
  // 0.5.103: requests to government bodies.
  { key: "requests", label: "Government requests", activeOn: "/relations/requests/" },
  // 0.5.101: every open follow-up, the owner's own first.
  { key: "followups", label: "Follow-ups" },
] as const satisfies readonly ModuleTab[];
export type RelationsTab = (typeof RELATIONS_TABS)[number]["key"];

export const MODULE_TABS: Record<ModuleKey, readonly ModuleTab[]> = {
  procurement: PROCUREMENT_TABS,
  inventory: [],
  accounting: ACCOUNTING_TABS,
  hr: HR_TABS,
  sales: SALES_TABS,
  relations: RELATIONS_TABS,
};

// Module sections that are their own page rather than a tab, listed in the
// sidebar ahead of the module's tabs. Named "Sales Dashboard", not just
// "Dashboard", since the Department's own "Dashboard" entry sits above it.
// `adminOnly`: hidden from a Department's view-only members, like an
// admin-only tab (the General Ledger, 0.5.43, is Admin-level until F1).
export const MODULE_EXTRA_PAGES: Partial<Record<ModuleKey, { key: string; label: string; href: string; adminOnly?: boolean }[]>> = {
  sales: [{ key: "dashboard", label: "Sales Dashboard", href: "/sales/dashboard" }],
  accounting: [{ key: "books", label: "General Ledger", href: "/accounting/books", adminOnly: true }],
  // 0.5.104: Investor & Government Relations' overview.
  // 0.5.125: the cap table.
  relations: [
    { key: "dashboard", label: "Relations Dashboard", href: "/relations/dashboard" },
    { key: "captable", label: "Cap table", href: "/relations/cap-table" },
  ],
};

export function visibleModuleTabs<T extends ModuleTab>(tabs: readonly T[], isAdmin: boolean): T[] {
  return tabs.filter((t) => isAdmin || !t.adminOnly);
}
