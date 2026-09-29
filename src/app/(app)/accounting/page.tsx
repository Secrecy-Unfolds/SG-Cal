import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { canAccessModule } from "@/lib/orgModules";
import { listPayrollRunsPage, listTransactions, listTransactionsPage, redactPayrollTransactionsForViewer } from "@/lib/accounting";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { listExpenseBudgets, listExpenseBudgetsPage } from "@/lib/expenseBudgets";
import { listRecurringExpenses } from "@/lib/recurringExpenses";
import { listRecurringIncome } from "@/lib/recurringIncome";
import { listFinancialAccounts, listFinancialAccountsPage } from "@/lib/financialAccounts";
import { listClosedPeriods } from "@/lib/periodClosing";
import { listCapitalEntries, listCapitalEntriesPage } from "@/lib/capital";
import { listCapitalBudgets, listCapitalBudgetsPage } from "@/lib/capitalBudgets";
import { listProducts } from "@/lib/procurement";
import { listAllPayouts, listInvestments, listInvestors } from "@/lib/investors";
import { listGovernmentSupport, listGovernmentSupporters } from "@/lib/governmentSupport";
import { listCustomers, listCustomersPage } from "@/lib/customers";
import { listInvoices } from "@/lib/invoices";
import { getBaseCurrency } from "@/lib/settings";
import { getExchangeRateSnapshot } from "@/lib/exchangeRates";
import AccountingTabs from "@/components/accounting/AccountingTabs";

export default async function AccountingPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  const isAdmin = isAdminLevel(session.role);
  // Organization structure Phase 4: a plain user whose Department maps to
  // "accounting" can view this page too — VIEW-only.
  if (!isAdmin && !(await canAccessModule(session, "accounting"))) redirect("/");

  const [
    transactions,
    transactionsPage,
    expenseBudgets,
    expenseBudgetsPage,
    recurringExpenses,
    recurringIncome,
    financialAccounts,
    financialAccountsPage,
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
    baseCurrency,
    exchangeRateSnapshot,
  ] = await Promise.all([
    listTransactions(),
    listTransactionsPage(1, DEFAULT_PAGE_SIZE),
    listExpenseBudgets(),
    listExpenseBudgetsPage(1, DEFAULT_PAGE_SIZE),
    listRecurringExpenses(1, DEFAULT_PAGE_SIZE),
    listRecurringIncome(1, DEFAULT_PAGE_SIZE),
    listFinancialAccounts(),
    listFinancialAccountsPage(1, DEFAULT_PAGE_SIZE),
    listClosedPeriods(1, DEFAULT_PAGE_SIZE),
    listPayrollRunsPage(1, DEFAULT_PAGE_SIZE),
    listCapitalEntries(),
    listCapitalEntriesPage(1, DEFAULT_PAGE_SIZE),
    listCapitalBudgets(),
    listCapitalBudgetsPage(1, DEFAULT_PAGE_SIZE),
    listProducts(),
    listInvestors(1, DEFAULT_PAGE_SIZE),
    listInvestments(),
    listAllPayouts(),
    listGovernmentSupporters(1, DEFAULT_PAGE_SIZE),
    listGovernmentSupport(),
    listInvoices(1, DEFAULT_PAGE_SIZE),
    listCustomers(),
    listCustomersPage(1, DEFAULT_PAGE_SIZE),
    getBaseCurrency(),
    getExchangeRateSnapshot(),
  ]);

  return (
    <AccountingTabs
      transactions={redactPayrollTransactionsForViewer(transactions, isAdmin)}
      transactionsPage={{
        rows: redactPayrollTransactionsForViewer(transactionsPage.rows, isAdmin),
        total: transactionsPage.total,
      }}
      expenseBudgets={expenseBudgets}
      expenseBudgetsPage={expenseBudgetsPage}
      recurringExpenses={recurringExpenses}
      recurringIncome={recurringIncome}
      financialAccounts={financialAccounts}
      financialAccountsPage={financialAccountsPage}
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
      baseCurrency={baseCurrency}
      exchangeRateSnapshot={exchangeRateSnapshot}
      actorRole={session.role}
      isAdmin={isAdmin}
    />
  );
}
