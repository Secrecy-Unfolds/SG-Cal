"use client";

import { useState } from "react";
import TransactionsListClient from "@/components/accounting/TransactionsListClient";
import ExpenseBudgetsClient from "@/components/accounting/ExpenseBudgetsClient";
import RecurringExpensesClient from "@/components/accounting/RecurringExpensesClient";
import RecurringIncomeClient from "@/components/accounting/RecurringIncomeClient";
import FinancialAccountsClient from "@/components/accounting/FinancialAccountsClient";
import ClosedPeriodsClient from "@/components/accounting/ClosedPeriodsClient";
import type { AccountingTransactionRow } from "@/lib/accounting";
import type { PaginatedResult } from "@/lib/pagination";
import type { ExpenseBudgetRow } from "@/lib/expenseBudgets";
import type { RecurringExpenseRow } from "@/lib/recurringExpenses";
import type { RecurringIncomeRow } from "@/lib/recurringIncome";
import type { BankLedgerStatus, FinancialAccountRow } from "@/lib/financialAccounts";
import type { ClosedPeriodRow } from "@/lib/periodClosing";
import type { ProjectWithTeams } from "@/lib/projects";
import type { DepartmentOption } from "@/components/organization/DepartmentPicker";
import type { UserRole } from "@/lib/users";
import type { ExchangeRateSnapshot } from "@/lib/currencyDisplay";
import FolderTabs from "@/components/hud/FolderTabs";
import TabFade from "@/components/hud/TabFade";

type SubTab = "transactions" | "budgets" | "recurringExpenses" | "recurringIncome" | "accounts" | "closedPeriods";

export default function LedgerPanel({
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
  projects,
  departments,
  myDepartmentId,
  baseCurrency,
  exchangeRateSnapshot,
  actorRole,
  isAdmin,
  canClaim = false,
}: {
  transactions: AccountingTransactionRow[];
  transactionsPage: PaginatedResult<AccountingTransactionRow>;
  // Full, unpaginated list — ExpenseBudgetsClient's own totals/blended
  // aggregate tiles need every budget, not just the current page.
  expenseBudgets: ExpenseBudgetRow[];
  expenseBudgetsPage: PaginatedResult<ExpenseBudgetRow>;
  recurringExpenses: PaginatedResult<RecurringExpenseRow>;
  recurringIncome: PaginatedResult<RecurringIncomeRow>;
  // Full, unpaginated list — needed by TransactionsListClient's Add
  // Transaction / ExpenseBudgetFormModal-style account dropdowns.
  financialAccounts: FinancialAccountRow[];
  financialAccountsPage: PaginatedResult<FinancialAccountRow>;
  bankStatus: BankLedgerStatus;
  closedPeriods: PaginatedResult<ClosedPeriodRow>;
  // v4 per-record narrowing — feeds every sub-tab's optional Team/Project
  // picker.
  projects: ProjectWithTeams[];
  // Org-hierarchy dashboard redesign — feeds TransactionsListClient's new
  // Department field.
  departments: DepartmentOption[];
  myDepartmentId: number | null;
  baseCurrency: string;
  exchangeRateSnapshot: ExchangeRateSnapshot;
  actorRole: UserRole;
  isAdmin: boolean;
  canClaim?: boolean;
}) {
  const [subTab, setSubTab] = useState<SubTab>("transactions");

  return (
    <div>
      <FolderTabs
        tabs={[
          { key: "transactions", label: "Transactions" },
          { key: "budgets", label: "Expense budgets" },
          { key: "recurringExpenses", label: "Recurring expenses" },
          { key: "recurringIncome", label: "Recurring income" },
          { key: "accounts", label: "Accounts" },
          { key: "closedPeriods", label: "Closed periods" },
        ]}
        active={subTab}
        onChange={setSubTab}
      />

      <TabFade tabKey={subTab}>
        {subTab === "transactions" && (
          <TransactionsListClient
            transactions={transactions}
            initialPage={transactionsPage}
            financialAccounts={financialAccounts}
            projects={projects}
            departments={departments}
            myDepartmentId={myDepartmentId}
            baseCurrency={baseCurrency}
            exchangeRateSnapshot={exchangeRateSnapshot}
            actorRole={actorRole}
            isAdmin={isAdmin}
            canClaim={canClaim}
          />
        )}
        {subTab === "budgets" && (
          <ExpenseBudgetsClient
            budgets={expenseBudgets}
            initialPage={expenseBudgetsPage}
            projects={projects}
            baseCurrency={baseCurrency}
            exchangeRateSnapshot={exchangeRateSnapshot}
            isAdmin={isAdmin}
          />
        )}
        {subTab === "recurringExpenses" && (
          <RecurringExpensesClient initial={recurringExpenses} projects={projects} bankAccounts={financialAccounts} isAdmin={isAdmin} />
        )}
        {subTab === "recurringIncome" && (
          <RecurringIncomeClient initial={recurringIncome} projects={projects} bankAccounts={financialAccounts} isAdmin={isAdmin} />
        )}
        {subTab === "accounts" && <FinancialAccountsClient initial={financialAccountsPage} bankStatus={bankStatus} isAdmin={isAdmin} />}
        {subTab === "closedPeriods" && <ClosedPeriodsClient initial={closedPeriods} actorRole={actorRole} />}
      </TabFade>
    </div>
  );
}
