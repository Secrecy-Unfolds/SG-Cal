import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { getBaseCurrency, getDigestSettings, getStandardShiftStartTime, getCompanyVatin } from "@/lib/settings";
import { listExchangeRates } from "@/lib/exchangeRates";
import SettingsForm from "@/components/SettingsForm";
import ExchangeRatesManager from "@/components/ExchangeRatesManager";
import PageHeader from "@/components/hud/PageHeader";
import PdfFontCard from "@/components/PdfFontCard";
import { arabicFontState } from "@/lib/pdf/fonts";
import ApprovalRulesCard from "@/components/ApprovalRulesCard";
import PayrollRatesCard from "@/components/PayrollRatesCard";
import { getPayRates } from "@/lib/payroll";
import { getApprovalRule } from "@/lib/approvals";
import ScheduledJobsCard from "@/components/ScheduledJobsCard";
import { listJobSteps } from "@/lib/jobSteps";

export default async function SettingsPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "super_admin") redirect("/");

  const [digestSettings, baseCurrency, standardShiftStartTime, exchangeRates, companyVatin, expenseRule, payRates, jobSteps] = await Promise.all([
    getDigestSettings(),
    getBaseCurrency(),
    getStandardShiftStartTime(),
    listExchangeRates(),
    getCompanyVatin(),
    getApprovalRule("expense"),
    getPayRates(),
    listJobSteps(),
  ]);

  return (
    <div className="max-w-2xl space-y-6">
      <PageHeader label="CONFIGURATION" title="Settings" />
      <SettingsForm initialSettings={{ ...digestSettings, baseCurrency, standardShiftStartTime, companyVatin }} />
      <ApprovalRulesCard initial={expenseRule} baseCurrency={baseCurrency} />
      <PayrollRatesCard initial={payRates} baseCurrency={baseCurrency} />
      <ExchangeRatesManager baseCurrency={baseCurrency} initialRates={exchangeRates} />
      <PdfFontCard initial={arabicFontState()} />
      <ScheduledJobsCard rows={jobSteps} now={new Date()} />
    </div>
  );
}
