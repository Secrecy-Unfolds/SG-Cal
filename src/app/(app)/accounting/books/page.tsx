import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { getBaseCurrency } from "@/lib/settings";
import { listCurrencies } from "@/lib/currencies";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { toMuscatDateInput } from "@/lib/time";
import { listGlAccounts } from "@/lib/gl/accounts";
import { listJournalEntriesPage, trialBalance } from "@/lib/gl/journal";
import { listGlWaiting } from "@/lib/gl/postings";
import { historyStatus, listCategoryMappings } from "@/lib/gl/history";
import GeneralLedgerTabs from "@/components/accounting/gl/GeneralLedgerTabs";

// Accounting → General Ledger (0.5.43, docs/erp-v6-roadmap.md "F4 build
// plan"): the journal, the chart of accounts, the trial balance, and
// (0.5.45) what is waiting to post.
// Admin-level, like its routes (lib/gl/routeAccess.ts); anyone else gets
// "not found" (Data security rule 3). Changes are the Super Admin's.
// 0.5.47: converting history (lib/gl/history.ts).
export default async function GeneralLedgerPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!isAdminLevel(session.role)) notFound();

  const today = toMuscatDateInput(new Date());
  const [accounts, entries, balance, waiting, history, mappings, baseCurrency, currencies] = await Promise.all([
    listGlAccounts(),
    listJournalEntriesPage({}, 1, DEFAULT_PAGE_SIZE),
    trialBalance(today),
    listGlWaiting(),
    historyStatus(),
    listCategoryMappings(),
    getBaseCurrency(),
    listCurrencies(),
  ]);

  return (
    <GeneralLedgerTabs
      accounts={accounts}
      entries={entries}
      trialBalance={balance}
      waiting={waiting}
      historyStatus={history}
      categoryMappings={mappings}
      baseCurrency={baseCurrency}
      currencies={[baseCurrency, ...currencies.filter((c) => c !== baseCurrency)]}
      today={today}
      isSuperAdmin={session.role === "super_admin"}
    />
  );
}
