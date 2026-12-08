"use client";

import { useState } from "react";
import CapitalLedgerClient from "@/components/accounting/CapitalLedgerClient";
import InvestorsClient from "@/components/accounting/InvestorsClient";
import GovernmentSupportClient from "@/components/accounting/GovernmentSupportClient";
import CapitalBudgetsClient from "@/components/accounting/CapitalBudgetsClient";
import type { CapitalEntryRow } from "@/lib/capital";
import type { CapitalBudgetRow } from "@/lib/capitalBudgets";
import type { InvestmentPayoutRow, InvestmentRow, InvestorRow } from "@/lib/investors";
import type { GovernmentSupportRow, GovernmentSupporterRow } from "@/lib/governmentSupport";
import type { ProductRow } from "@/lib/procurement";
import type { ProjectWithTeams } from "@/lib/projects";
import type { PaginatedResult } from "@/lib/pagination";
import type { ExchangeRateSnapshot } from "@/lib/currencyDisplay";
import FolderTabs from "@/components/hud/FolderTabs";
import TabFade from "@/components/hud/TabFade";
import type { BankAccountOption } from "@/lib/financialAccounts";

type SubTab = "entries" | "budgets" | "investors" | "government";

export default function CapitalPanel({
  capitalEntries,
  capitalEntriesPage,
  capitalBudgets,
  capitalBudgetsPage,
  products,
  projects,
  investors,
  investments,
  payouts,
  governmentSupporters,
  governmentSupport,
  baseCurrency,
  exchangeRateSnapshot,
  bankAccounts,
  isAdmin,
  isSuperAdmin = false,
}: {
  // Full, unpaginated list — CapitalLedgerClient's own totals/blended
  // aggregate tiles need every entry, not just the current page.
  capitalEntries: CapitalEntryRow[];
  capitalEntriesPage: PaginatedResult<CapitalEntryRow>;
  // Full, unpaginated list — CapitalBudgetsClient's own totals/blended
  // aggregate tiles need every budget, not just the current page.
  capitalBudgets: CapitalBudgetRow[];
  capitalBudgetsPage: PaginatedResult<CapitalBudgetRow>;
  products: ProductRow[];
  // v4 per-record narrowing — feeds the Budgets sub-tab's New Budget
  // modal's Team/Project picker.
  projects: ProjectWithTeams[];
  investors: PaginatedResult<InvestorRow>;
  investments: InvestmentRow[];
  payouts: InvestmentPayoutRow[];
  governmentSupporters: PaginatedResult<GovernmentSupporterRow>;
  governmentSupport: GovernmentSupportRow[];
  baseCurrency: string;
  exchangeRateSnapshot: ExchangeRateSnapshot;
  // 0.5.64: the bank and cash accounts the capital forms offer.
  bankAccounts: BankAccountOption[];
  isAdmin: boolean;
  isSuperAdmin?: boolean;
}) {
  const [subTab, setSubTab] = useState<SubTab>("entries");

  return (
    <div>
      <FolderTabs
        tabs={[
          { key: "entries", label: "Capital ledger" },
          { key: "budgets", label: "Budgets" },
          { key: "investors", label: "Investors" },
          { key: "government", label: "Government support" },
        ]}
        active={subTab}
        onChange={setSubTab}
      />

      <TabFade tabKey={subTab}>
        {subTab === "entries" && (
          <CapitalLedgerClient
            entries={capitalEntries}
            initialPage={capitalEntriesPage}
            baseCurrency={baseCurrency}
            exchangeRateSnapshot={exchangeRateSnapshot}
            bankAccounts={bankAccounts}
            isAdmin={isAdmin}
          />
        )}
        {subTab === "budgets" && (
          <CapitalBudgetsClient
            budgets={capitalBudgets}
            initialPage={capitalBudgetsPage}
            products={products}
            projects={projects}
            baseCurrency={baseCurrency}
            exchangeRateSnapshot={exchangeRateSnapshot}
            isAdmin={isAdmin}
          />
        )}
        {subTab === "investors" && (
          <InvestorsClient
            initial={investors}
            investments={investments}
            payouts={payouts}
            bankAccounts={bankAccounts}
            isAdmin={isAdmin}
            isSuperAdmin={isSuperAdmin}
          />
        )}
        {subTab === "government" && (
          <GovernmentSupportClient
            initial={governmentSupporters}
            records={governmentSupport}
            bankAccounts={bankAccounts}
            isAdmin={isAdmin}
          />
        )}
      </TabFade>
    </div>
  );
}
