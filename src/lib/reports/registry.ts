import type { ReportDefinition } from "@/lib/reports/context";
import { inventoryReport } from "@/lib/reports/inventoryReport";
import { ledgerReport } from "@/lib/reports/ledgerReport";
import { payrollReport } from "@/lib/reports/payrollReport";
import { attendanceReport } from "@/lib/reports/attendanceReport";
import { leaveBalancesReport, leaveRequestsReport } from "@/lib/reports/leaveReports";
import { salesReport } from "@/lib/reports/salesReport";
import { kpiReport } from "@/lib/reports/kpiReport";
import { employeeProfileReport } from "@/lib/reports/employeeProfileReport";
import { procurementPeriodReport } from "@/lib/reports/periodReports";
import { ageingReport } from "@/lib/reports/ageingReport";
import { vatReturnReport } from "@/lib/reports/vatReturnReport";
import { relationsPipelineReport } from "@/lib/reports/relationsReport";
import { capTableReport } from "@/lib/reports/capTableReport";
import { crmPipelineReport } from "@/lib/reports/crmPipelineReport";
import { crmCommissionReport } from "@/lib/reports/crmCommissionReport";
import {
  glBalanceSheetReport,
  glGeneralLedgerReport,
  glProfitAndLossReport,
  glTrialBalanceReport,
} from "@/lib/reports/glStatementReports";

// Every report on the Reports page (/reports), in display order within each
// group. One entry per report: its catalog entry (what the page shows), who
// may run it (the same rule as the page that holds that data), and the
// builder that feeds both the PDF and the CSV.
export const REPORTS: ReportDefinition[] = [
  employeeProfileReport,
  attendanceReport,
  leaveRequestsReport,
  leaveBalancesReport,
  ledgerReport,
  payrollReport,
  // The journal's statements (0.5.48), Admin-level only.
  glProfitAndLossReport,
  glBalanceSheetReport,
  glTrialBalanceReport,
  glGeneralLedgerReport,
  // What customers owe us and we owe vendors, by age (0.5.70), Admin-level.
  ageingReport,
  // The quarterly VAT return (0.5.76), Admin-level.
  vatReturnReport,
  salesReport,
  // 0.5.119: Customer Relations' pipeline, for the CEO or the board.
  crmPipelineReport,
  // 0.5.124: commission owed to agents and referral partners.
  crmCommissionReport,
  procurementPeriodReport,
  inventoryReport,
  kpiReport,
  // 0.5.109: Investor & Government Relations' pipeline, for the CEO or the board.
  relationsPipelineReport,
  // 0.5.125: the cap table.
  capTableReport,
];

export function reportByKey(key: string): ReportDefinition | null {
  return REPORTS.find((r) => r.catalog.key === key) ?? null;
}
