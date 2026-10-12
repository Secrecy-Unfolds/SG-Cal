"use client";

import { useState } from "react";
import PageHeader from "@/components/hud/PageHeader";
import FolderTabs from "@/components/hud/FolderTabs";
import type { KpiPeriodRow } from "@/lib/kpi";
import KpiPeriodsPanel from "@/components/kpi/KpiPeriodsPanel";
import KpiGoalsPanel from "@/components/kpi/KpiGoalsPanel";
import KpiTeamSummaryPanel from "@/components/kpi/KpiTeamSummaryPanel";

export type Employee = { id: number; username: string };

function defaultPeriodId(periods: KpiPeriodRow[]): number | "" {
  const open = periods.find((p) => p.status === "open");
  return open?.id ?? periods[0]?.id ?? "";
}

export default function KpiPageClient({
  periods: initialPeriods,
  employees,
  isAdmin,
  isSuperAdmin,
}: {
  periods: KpiPeriodRow[];
  employees: Employee[];
  isAdmin: boolean;
  isSuperAdmin: boolean;
}) {
  const [tab, setTab] = useState<"team" | "goals" | "periods">("team");
  const [periods, setPeriods] = useState(initialPeriods);
  // Shared across the Team and Goals tabs, so "View" on a Team row lands on
  // the same period in Goals. employeeId is Goals-only (Team has no single
  // selected person).
  const [periodId, setPeriodId] = useState<number | "">(() => defaultPeriodId(initialPeriods));
  const [employeeId, setEmployeeId] = useState<number | "">(employees[0]?.id ?? "");

  function handlePeriodsChange(next: KpiPeriodRow[]) {
    setPeriods(next);
    // A just-created period wasn't in scope for the earlier default pick.
    if (periodId === "") setPeriodId(defaultPeriodId(next));
  }

  function viewEmployee(id: number) {
    setEmployeeId(id);
    setTab("goals");
  }

  const tabs = isAdmin
    ? [
        { key: "team" as const, label: "Team" },
        { key: "goals" as const, label: "Goals" },
        { key: "periods" as const, label: "Periods" },
      ]
    : [
        { key: "team" as const, label: "Team" },
        { key: "goals" as const, label: "Goals" },
      ];

  return (
    <div>
      <PageHeader label="HR" title="KPIs" />
      <FolderTabs tabs={tabs} active={tab} onChange={setTab} />
      {tab === "team" && <KpiTeamSummaryPanel periods={periods} periodId={periodId} onPeriodIdChange={setPeriodId} onView={viewEmployee} />}
      {tab === "goals" && (
        <KpiGoalsPanel
          periods={periods}
          employees={employees}
          isAdmin={isAdmin}
          periodId={periodId}
          employeeId={employeeId}
          onPeriodIdChange={setPeriodId}
          onEmployeeIdChange={setEmployeeId}
        />
      )}
      {tab === "periods" && isAdmin && (
        <KpiPeriodsPanel periods={periods} onPeriodsChange={handlePeriodsChange} isSuperAdmin={isSuperAdmin} />
      )}
    </div>
  );
}
