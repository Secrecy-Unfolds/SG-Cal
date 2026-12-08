"use client";

import { useState } from "react";
import PageHeader from "@/components/hud/PageHeader";
import FolderTabs from "@/components/hud/FolderTabs";
import TabFade from "@/components/hud/TabFade";
import JournalClient from "@/components/accounting/gl/JournalClient";
import ChartOfAccountsClient from "@/components/accounting/gl/ChartOfAccountsClient";
import TrialBalanceClient from "@/components/accounting/gl/TrialBalanceClient";
import WaitingToPostClient from "@/components/accounting/gl/WaitingToPostClient";
import ConvertHistoryClient from "@/components/accounting/gl/ConvertHistoryClient";
import YearEndClient from "@/components/accounting/gl/YearEndClient";
import FixedAssetsClient from "@/components/accounting/gl/FixedAssetsClient";
import type { GlWaitingRow } from "@/lib/gl/postings";
import type { CategoryMappingRow, HistoryStatus } from "@/lib/gl/historyDisplay";
import type { PaginatedResult } from "@/lib/pagination";
import type { GlAccountRow, GlEntryRow, TrialBalance } from "@/lib/gl/glDisplay";

type Tab = "journal" | "chart" | "trial" | "waiting" | "history" | "fixed-assets" | "year-end";

// Accounting → General Ledger (0.5.43): the double-entry books.
export default function GeneralLedgerTabs({
  accounts,
  entries,
  trialBalance,
  waiting,
  historyStatus,
  categoryMappings,
  baseCurrency,
  currencies,
  today,
  isSuperAdmin,
}: {
  accounts: GlAccountRow[];
  entries: PaginatedResult<GlEntryRow>;
  trialBalance: TrialBalance;
  waiting: GlWaitingRow[];
  historyStatus: HistoryStatus;
  categoryMappings: CategoryMappingRow[];
  baseCurrency: string;
  currencies: string[];
  today: string;
  isSuperAdmin: boolean;
}) {
  const [tab, setTab] = useState<Tab>("journal");
  const [waitingRows, setWaitingRows] = useState(waiting);
  const tabs: { key: Tab; label: string }[] = [
    { key: "journal", label: "Journal" },
    { key: "chart", label: "Chart of accounts" },
    { key: "trial", label: "Trial balance" },
    { key: "waiting", label: waitingRows.length > 0 ? `Waiting to post (${waitingRows.length})` : "Waiting to post" },
    { key: "history", label: "Convert history" },
    // 0.5.85 (A7): fixed assets and depreciation.
    { key: "fixed-assets", label: "Fixed assets" },
    // 0.5.82: closing a year into Retained earnings.
    { key: "year-end", label: "Year-end close" },
  ];

  return (
    <div>
      <PageHeader label="ACCOUNTING" title="General Ledger" />
      <p className="text-xs text-black/50 dark:text-white/50 mb-4 max-w-3xl">
        The double-entry books, in {baseCurrency}. Every entry balances, and a posted entry is never edited: a mistake
        is undone by reversing it. Ledger transactions, payroll, recurring items, customer and vendor invoices, vendor
        payments and capital post here on their own. Records from before automatic posting started join from the
        Convert history tab.
      </p>
      <FolderTabs tabs={tabs} active={tab} onChange={setTab} />
      <TabFade tabKey={tab}>
        {tab === "journal" && (
          <JournalClient
            initial={entries}
            accounts={accounts}
            baseCurrency={baseCurrency}
            currencies={currencies}
            today={today}
            isSuperAdmin={isSuperAdmin}
          />
        )}
        {tab === "chart" && <ChartOfAccountsClient accounts={accounts} isSuperAdmin={isSuperAdmin} />}
        {tab === "trial" && <TrialBalanceClient initial={trialBalance} />}
        {tab === "waiting" && <WaitingToPostClient rows={waitingRows} onRowsChange={setWaitingRows} />}
        {tab === "history" && (
          <ConvertHistoryClient
            accounts={accounts}
            initialStatus={historyStatus}
            initialMappings={categoryMappings}
            baseCurrency={baseCurrency}
            isSuperAdmin={isSuperAdmin}
            onWaitingChange={setWaitingRows}
          />
        )}
        {tab === "fixed-assets" && <FixedAssetsClient isSuperAdmin={isSuperAdmin} />}
        {tab === "year-end" && <YearEndClient today={today} isSuperAdmin={isSuperAdmin} />}
      </TabFade>
    </div>
  );
}
