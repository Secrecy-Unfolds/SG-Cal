"use client";

import LedgerPanel from "@/components/accounting/LedgerPanel";
import PayrollRunsClient from "@/components/accounting/PayrollRunsClient";
import CapitalPanel from "@/components/accounting/CapitalPanel";
import JournalStatementsClient from "@/components/accounting/gl/JournalStatementsClient";
import InvoicesPanel from "@/components/accounting/InvoicesPanel";
import type { AccountingTransactionRow, PayrollRunRow } from "@/lib/accounting";
import type { PaginatedResult } from "@/lib/pagination";
import type { CustomerRow } from "@/lib/customers";
import type { IssuedInvoiceRow } from "@/lib/invoices";
import type { ExpenseBudgetRow } from "@/lib/expenseBudgets";
import type { RecurringExpenseRow } from "@/lib/recurringExpenses";
import type { RecurringIncomeRow } from "@/lib/recurringIncome";
import type { BankLedgerStatus, FinancialAccountRow } from "@/lib/financialAccounts";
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
import SiblingTeamsSummaryCard from "@/components/organization/SiblingTeamsSummaryCard";
import { useUrlTab } from "@/components/useUrlTab";
import { ACCOUNTING_TABS } from "@/lib/moduleTabs";
import AgeingClient from "@/components/accounting/AgeingClient";
import VatReturnClient from "@/components/accounting/VatReturnClient";
import BankReconciliationClient from "@/components/accounting/BankReconciliationClient";
import PaymentRunsClient from "@/components/accounting/PaymentRunsClient";

const TAB_KEYS = ACCOUNTING_TABS.map((t) => t.key);

export default function AccountingTabs({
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
  myDepartmentId,
  siblingTeams,
  baseCurrency,
  exchangeRateSnapshot,
  actorRole,
  isAdmin,
  canClaim = false,
  canRunPayments = false,
  actorId = 0,
}: {
  transactions: AccountingTransactionRow[];
  transactionsPage: PaginatedResult<AccountingTransactionRow>;
  expenseBudgets: ExpenseBudgetRow[];
  expenseBudgetsPage: PaginatedResult<ExpenseBudgetRow>;
  recurringExpenses: PaginatedResult<RecurringExpenseRow>;
  recurringIncome: PaginatedResult<RecurringIncomeRow>;
  financialAccounts: FinancialAccountRow[];
  financialAccountsPage: PaginatedResult<FinancialAccountRow>;
  bankStatus: BankLedgerStatus;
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
  // 0.5.89 (A2): staff with Edit on Accounting file expense claims.
  canClaim?: boolean;
  // 0.5.91 (A3): the accountant, the CEO or the Super Admin.
  canRunPayments?: boolean;
  actorId?: number;
}) {
  const tab = useUrlTab(TAB_KEYS, "ledger");

  return (
    <div>
      <PageHeader label="ACCOUNTING" title={ACCOUNTING_TABS.find((t) => t.key === tab)?.label ?? "Accounting"} />

      <SiblingTeamsSummaryCard teams={siblingTeams} />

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
          bankStatus={bankStatus}
          closedPeriods={closedPeriods}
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
      {tab === "payroll" && <PayrollRunsClient initial={payrollRuns} bankAccounts={financialAccounts} isAdmin={isAdmin} />}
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
          bankAccounts={financialAccounts}
          isAdmin={isAdmin}
          isSuperAdmin={actorRole === "super_admin"}
        />
      )}
      {/* The statements from the journal (0.5.48), the only ones since
          0.5.50. Admin-level, like the ledger (lib/gl/routeAccess.ts); the
          tab is adminOnly in lib/moduleTabs.ts. */}
      {tab === "statements" && isAdmin && (
        <JournalStatementsClient baseCurrency={baseCurrency} departments={departments} projects={projects} />
      )}
      {tab === "owed" && isAdmin && <AgeingClient />}
      {tab === "vat" && isAdmin && <VatReturnClient />}
      {tab === "payment-runs" && (isAdmin || canRunPayments) && (
        <PaymentRunsClient bankAccounts={financialAccounts} myId={actorId} isSuperAdmin={actorRole === "super_admin"} />
      )}
      {tab === "bank" && isAdmin && <BankReconciliationClient bankAccounts={financialAccounts} canPost={actorRole === "super_admin"} />}
      {tab === "invoices" && (
        <InvoicesPanel
          invoices={invoices}
          bankAccounts={financialAccounts}
          customers={customers}
          customersPage={customersPage}
          projects={projects}
          isAdmin={isAdmin}
        />
      )}
    </div>
  );
}
