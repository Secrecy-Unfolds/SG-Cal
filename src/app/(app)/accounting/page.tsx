import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { canAccessModule, canModule } from "@/lib/orgModules";
import { paymentRunRoles } from "@/lib/paymentRuns";
import {
  listPayrollRunsPage,
  listTransactions,
  listTransactionsPage,
  redactPayrollTransactionsForViewer,
  transactionsForBrowser,
} from "@/lib/accounting";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { listExpenseBudgets, listExpenseBudgetsPage } from "@/lib/expenseBudgets";
import { listRecurringExpenses } from "@/lib/recurringExpenses";
import { listRecurringIncome } from "@/lib/recurringIncome";
import { bankLedgerStatus, listFinancialAccounts, listFinancialAccountsPage } from "@/lib/financialAccounts";
import { listClosedPeriods } from "@/lib/periodClosing";
import { listCapitalEntries, listCapitalEntriesPage } from "@/lib/capital";
import { listCapitalBudgets, listCapitalBudgetsPage } from "@/lib/capitalBudgets";
import { listProducts } from "@/lib/procurement";
import { listAllPayouts, listInvestments, listInvestors } from "@/lib/investors";
import { listGovernmentSupport, listGovernmentSupporters } from "@/lib/governmentSupport";
import { listCustomers, listCustomersPage } from "@/lib/customers";
import { listInvoices } from "@/lib/invoices";
import { listProjectsWithTeams } from "@/lib/projects";
import { listDepartments } from "@/lib/org";
import { getEmployeeDetails } from "@/lib/hr";
import { getBaseCurrency } from "@/lib/settings";
import { getExchangeRateSnapshot } from "@/lib/exchangeRates";
import { loadOrgSnapshot } from "@/lib/orgHierarchy";
import { getRecordScopeForUser, getSiblingTeamCounts, getSiblingTeamIds, type RecordScope } from "@/lib/orgScope";
import AccountingTabs from "@/components/accounting/AccountingTabs";

// v4 per-record narrowing — the 6 Accounting tables that carry an optional
// Team/Project tag (docs/erp-v4-roadmap.md's "Visibility & access
// control"). Used both for the scoped listXPage() calls below and as the
// combined-across-tables sibling-Team summary's table list.
const SCOPED_ACCOUNTING_TABLES = [
  "accounting_transactions",
  "capital_budgets",
  "issued_invoices",
  "recurring_expenses",
  "recurring_income",
  "expense_budgets",
];

export default async function AccountingPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  const isAdmin = isAdminLevel(session.role);
  // Organization structure Phase 4: a plain user whose Department maps to
  // "accounting" can view this page too — VIEW-only.
  if (!isAdmin && !(await canAccessModule(session, "accounting"))) redirect("/");
  // 0.5.89 (A2): staff with Edit on Accounting file expense claims.
  const canClaim = !isAdmin && (await canModule(session, "accounting", "edit"));
  // 0.5.91 (A3): payment runs, for the accountant and the releasers.
  const runRoles = await paymentRunRoles(session);

  // v4 per-record narrowing (lib/orgScope.ts) — snapshot computed once and
  // shared across the record-scope filter (all 6 scoped listXPage() calls
  // below) AND a Team Lead's sibling-Team summary, not re-derived/re-queried.
  const snapshot = isAdmin ? null : await loadOrgSnapshot();
  const scope: RecordScope = isAdmin || !snapshot ? { kind: "all" } : getRecordScopeForUser(snapshot, session.uid);

  const [
    transactions,
    transactionsPage,
    expenseBudgets,
    expenseBudgetsPage,
    recurringExpenses,
    recurringIncome,
    financialAccounts,
    financialAccountsPage,
    bankStatus,
    closedPeriods,
    payrollRuns,
    capitalEntries,
    capitalEntriesPage,
    capitalBudgets,
    capitalBudgetsPage,
    products,
    investors,
    investments,
    payouts,
    governmentSupporters,
    governmentSupport,
    invoices,
    customers,
    customersPage,
    projects,
    departments,
    myDetails,
    baseCurrency,
    exchangeRateSnapshot,
  ] = await Promise.all([
    listTransactions(scope),
    listTransactionsPage(scope, 1, DEFAULT_PAGE_SIZE),
    listExpenseBudgets(scope),
    listExpenseBudgetsPage(scope, 1, DEFAULT_PAGE_SIZE),
    listRecurringExpenses(scope, 1, DEFAULT_PAGE_SIZE),
    listRecurringIncome(scope, 1, DEFAULT_PAGE_SIZE),
    listFinancialAccounts(),
    listFinancialAccountsPage(1, DEFAULT_PAGE_SIZE),
    bankLedgerStatus(),
    listClosedPeriods(1, DEFAULT_PAGE_SIZE),
    listPayrollRunsPage(1, DEFAULT_PAGE_SIZE),
    listCapitalEntries(),
    listCapitalEntriesPage(1, DEFAULT_PAGE_SIZE),
    listCapitalBudgets(scope),
    listCapitalBudgetsPage(scope, 1, DEFAULT_PAGE_SIZE),
    listProducts(),
    listInvestors(1, DEFAULT_PAGE_SIZE),
    listInvestments(),
    listAllPayouts(),
    listGovernmentSupporters(1, DEFAULT_PAGE_SIZE),
    listGovernmentSupport(),
    listInvoices(scope, 1, DEFAULT_PAGE_SIZE),
    listCustomers(),
    listCustomersPage(1, DEFAULT_PAGE_SIZE),
    listProjectsWithTeams(),
    listDepartments(),
    getEmployeeDetails(session.uid),
    getBaseCurrency(),
    getExchangeRateSnapshot(),
  ]);

  // A Team Lead sees an aggregate-only summary of sibling Teams in the same
  // Project — one combined count per sibling Team, summed across all 6
  // scoped Accounting tables, never row-level detail.
  const siblingTeamIds = snapshot ? getSiblingTeamIds(snapshot, session.uid) : [];
  const siblingCounts = await getSiblingTeamCounts(siblingTeamIds, SCOPED_ACCOUNTING_TABLES);
  const allTeams = projects.flatMap((p) => p.teams);
  const siblingTeams = siblingTeamIds.map((id) => ({
    name: allTeams.find((t) => t.id === id)?.name ?? `Team #${id}`,
    count: siblingCounts.get(id) ?? 0,
  }));

  // transactionsForBrowser: no receipt's storage address reaches the
  // browser, only the checked link (lib/accounting.ts, 0.5.37).
  return (
    <AccountingTabs
      transactions={transactionsForBrowser(redactPayrollTransactionsForViewer(transactions, isAdmin))}
      transactionsPage={{
        rows: transactionsForBrowser(redactPayrollTransactionsForViewer(transactionsPage.rows, isAdmin)),
        total: transactionsPage.total,
      }}
      expenseBudgets={expenseBudgets}
      expenseBudgetsPage={expenseBudgetsPage}
      recurringExpenses={recurringExpenses}
      recurringIncome={recurringIncome}
      financialAccounts={financialAccounts}
      financialAccountsPage={financialAccountsPage}
      bankStatus={bankStatus}
      closedPeriods={closedPeriods}
      payrollRuns={payrollRuns}
      capitalEntries={capitalEntries}
      capitalEntriesPage={capitalEntriesPage}
      capitalBudgets={capitalBudgets}
      capitalBudgetsPage={capitalBudgetsPage}
      products={products}
      investors={investors}
      investments={investments}
      payouts={payouts}
      governmentSupporters={governmentSupporters}
      governmentSupport={governmentSupport}
      invoices={invoices}
      customers={customers}
      customersPage={customersPage}
      projects={projects}
      departments={departments}
      myDepartmentId={myDetails?.department_id ?? null}
      siblingTeams={siblingTeams}
      baseCurrency={baseCurrency}
      exchangeRateSnapshot={exchangeRateSnapshot}
      actorRole={session.role}
      isAdmin={isAdmin}
      canClaim={canClaim}
      canRunPayments={runRoles.canPrepare || runRoles.canRelease}
      actorId={session.uid}
    />
  );
}
