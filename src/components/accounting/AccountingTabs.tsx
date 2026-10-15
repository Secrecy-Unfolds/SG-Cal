"use client";

import { useState } from "react";
import LedgerPanel from "@/components/accounting/LedgerPanel";
import PayrollRunsClient from "@/components/accounting/PayrollRunsClient";
import CapitalPanel from "@/components/accounting/CapitalPanel";
import StatementsClient from "@/components/accounting/StatementsClient";
import InvoicesPanel from "@/components/accounting/InvoicesPanel";
import type { AccountingTransactionRow, PayrollRunRow } from "@/lib/accounting";
import type { PaginatedResult } from "@/lib/pagination";
import type { CustomerRow } from "@/lib/customers";
import type { IssuedInvoiceRow } from "@/lib/invoices";
import type { ExpenseBudgetRow } from "@/lib/expenseBudgets";
import type { RecurringExpenseRow } from "@/lib/recurringExpenses";
import type { RecurringIncomeRow } from "@/lib/recurringIncome";
import type { FinancialAccountRow } from "@/lib/financialAccounts";
import type { ClosedPeriodRow } from "@/lib/periodClosing";
import type { CapitalEntryRow } from "@/lib/capital";
import type { CapitalBudgetRow } from "@/lib/capitalBudgets";
import type { InvestmentPayoutRow, InvestmentRow, InvestorRow } from "@/lib/investors";
import type { GovernmentSupportRow, GovernmentSupporterRow } from "@/lib/governmentSupport";
import type { ProductRow } from "@/lib/procurement";
import type { ProjectWithTeams } from "@/lib/projects";
import type { DepartmentOption } from "@/components/organization/DepartmentPicker";
import type { UserRole } from "@/lib/users";
import type { ExchangeRateSnapshot } from "@/lib/currencyDisplay";
import PageHeader from "@/components/hud/PageHeader";
import FolderTabs from "@/components/hud/FolderTabs";
import SiblingTeamsSummaryCard from "@/components/organization/SiblingTeamsSummaryCard";

type Tab = "ledger" | "payroll" | "capital" | "statements" | "invoices";

export default function AccountingTabs({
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
  projects,
  departments,
  myDepartmentId,
  siblingTeams,
  baseCurrency,
  exchangeRateSnapshot,
  actorRole,
  isAdmin,
}: {
  transactions: AccountingTransactionRow[];
  transactionsPage: PaginatedResult<AccountingTransactionRow>;
  expenseBudgets: ExpenseBudgetRow[];
  expenseBudgetsPage: PaginatedResult<ExpenseBudgetRow>;
  recurringExpenses: PaginatedResult<RecurringExpenseRow>;
  recurringIncome: PaginatedResult<RecurringIncomeRow>;
  financialAccounts: FinancialAccountRow[];
  financialAccountsPage: PaginatedResult<FinancialAccountRow>;
  closedPeriods: PaginatedResult<ClosedPeriodRow>;
  payrollRuns: PaginatedResult<PayrollRunRow>;
  capitalEntries: CapitalEntryRow[];
  capitalEntriesPage: PaginatedResult<CapitalEntryRow>;
  capitalBudgets: CapitalBudgetRow[];
  capitalBudgetsPage: PaginatedResult<CapitalBudgetRow>;
  products: ProductRow[];
  investors: PaginatedResult<InvestorRow>;
  investments: InvestmentRow[];
  payouts: InvestmentPayoutRow[];
  governmentSupporters: PaginatedResult<GovernmentSupporterRow>;
  governmentSupport: GovernmentSupportRow[];
  invoices: PaginatedResult<IssuedInvoiceRow>;
  customers: CustomerRow[];
  customersPage: PaginatedResult<CustomerRow>;
  // v4 per-record narrowing — feeds every sub-tab's optional Team/Project
  // picker.
  projects: ProjectWithTeams[];
  // Org-hierarchy dashboard redesign — feeds the Ledger's new Department
  // field.
  departments: DepartmentOption[];
  myDepartmentId: number | null;
  // v4 per-record narrowing — a Team Lead's aggregate-only summary of
  // sibling Teams' combined counts across all 6 scoped Accounting tables
  // (empty for anyone else). See lib/orgScope.ts's
  // getSiblingTeamIds/getSiblingTeamCounts.
  siblingTeams: { name: string; count: number }[];
  baseCurrency: string;
  exchangeRateSnapshot: ExchangeRateSnapshot;
  actorRole: UserRole;
  // Organization structure Phase 4: false for a department-module
  // "accounting" viewer — every tab below hides its own write affordances.
  isAdmin: boolean;
}) {
  const [tab, setTab] = useState<Tab>("ledger");

  return (
    <div>
      <PageHeader label="ACCOUNTING" title="Accounting" />

      <SiblingTeamsSummaryCard teams={siblingTeams} />

      <FolderTabs
        tabs={[
          { key: "ledger", label: "Ledger" },
          { key: "payroll", label: "Payroll" },
          { key: "capital", label: "Capital" },
          { key: "statements", label: "Statements" },
          { key: "invoices", label: "Invoices" },
        ]}
        active={tab}
        onChange={setTab}
      />

      {tab === "ledger" && (
        <LedgerPanel
          transactions={transactions}
          transactionsPage={transactionsPage}
          expenseBudgets={expenseBudgets}
          expenseBudgetsPage={expenseBudgetsPage}
          recurringExpenses={recurringExpenses}
          recurringIncome={recurringIncome}
          financialAccounts={financialAccounts}
          financialAccountsPage={financialAccountsPage}
          closedPeriods={closedPeriods}
          projects={projects}
          departments={departments}
          myDepartmentId={myDepartmentId}
          baseCurrency={baseCurrency}
          exchangeRateSnapshot={exchangeRateSnapshot}
          actorRole={actorRole}
          isAdmin={isAdmin}
        />
      )}
      {tab === "payroll" && <PayrollRunsClient initial={payrollRuns} isAdmin={isAdmin} />}
      {tab === "capital" && (
        <CapitalPanel
          capitalEntries={capitalEntries}
          capitalEntriesPage={capitalEntriesPage}
          capitalBudgets={capitalBudgets}
          capitalBudgetsPage={capitalBudgetsPage}
          products={products}
          projects={projects}
          investors={investors}
          investments={investments}
          payouts={payouts}
          governmentSupporters={governmentSupporters}
          governmentSupport={governmentSupport}
          baseCurrency={baseCurrency}
          exchangeRateSnapshot={exchangeRateSnapshot}
          isAdmin={isAdmin}
        />
      )}
      {tab === "statements" && (
        <StatementsClient baseCurrency={baseCurrency} exchangeRateSnapshot={exchangeRateSnapshot} />
      )}
      {tab === "invoices" && (
        <InvoicesPanel
          invoices={invoices}
          customers={customers}
          customersPage={customersPage}
          projects={projects}
          isAdmin={isAdmin}
        />
      )}
    </div>
  );
}
