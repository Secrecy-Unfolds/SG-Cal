"use client";

import { useState } from "react";
import PageHeader from "@/components/hud/PageHeader";
import ImportButton from "@/components/imports/ImportButton";
import FolderTabs from "@/components/hud/FolderTabs";
import type { KpiPeriodRow } from "@/lib/kpi";
import KpiPeriodsPanel from "@/components/kpi/KpiPeriodsPanel";
import KpiGoalsPanel from "@/components/kpi/KpiGoalsPanel";
import KpiTeamSummaryPanel from "@/components/kpi/KpiTeamSummaryPanel";
import DisciplineScoringPanel from "@/components/kpi/DisciplineScoringPanel";
import TabFade from "@/components/hud/TabFade";

export type Employee = { id: number; username: string };

function defaultPeriodId(periods: KpiPeriodRow[]): number | "" {
  const open = periods.find((p) => p.status === "open");
  return open?.id ?? periods[0]?.id ?? "";
}

export default function KpiPageClient({
  periods: initialPeriods,
  disciplinePeriods: initialDisciplinePeriods,
  employees,
  isAdmin,
  isSuperAdmin,
}: {
  periods: KpiPeriodRow[];
  // Employee Productivity & Discipline KPIs (Phase 1) — a separate period
  // list (kind='discipline'), own tab, own Periods sub-panel; kept fully
  // independent of Goals' periods/periodId/employeeId state below so
  // switching tabs never cross-contaminates the other's selection.
  disciplinePeriods: KpiPeriodRow[];
  employees: Employee[];
  isAdmin: boolean;
  isSuperAdmin: boolean;
}) {
  const [tab, setTab] = useState<"team" | "goals" | "periods" | "discipline" | "discipline-periods">("team");
  const [periods, setPeriods] = useState(initialPeriods);
  // Shared across the Team and Goals tabs, so "View" on a Team row lands on
  // the same period in Goals. employeeId is Goals-only (Team has no single
  // selected person).
  const [periodId, setPeriodId] = useState<number | "">(() => defaultPeriodId(initialPeriods));
  const [employeeId, setEmployeeId] = useState<number | "">(employees[0]?.id ?? "");

  const [disciplinePeriods, setDisciplinePeriods] = useState(initialDisciplinePeriods);
  const [disciplinePeriodId, setDisciplinePeriodId] = useState<number | "">(() => defaultPeriodId(initialDisciplinePeriods));
  const [disciplineEmployeeId, setDisciplineEmployeeId] = useState<number | "">(employees[0]?.id ?? "");

  function handlePeriodsChange(next: KpiPeriodRow[]) {
    setPeriods(next);
    // A just-created period wasn't in scope for the earlier default pick.
    if (periodId === "") setPeriodId(defaultPeriodId(next));
  }

  function handleDisciplinePeriodsChange(next: KpiPeriodRow[]) {
    setDisciplinePeriods(next);
    if (disciplinePeriodId === "") setDisciplinePeriodId(defaultPeriodId(next));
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
        { key: "discipline" as const, label: "Discipline" },
        { key: "discipline-periods" as const, label: "Discipline Periods" },
      ]
    : [
        { key: "team" as const, label: "Team" },
        { key: "goals" as const, label: "Goals" },
        { key: "discipline" as const, label: "Discipline" },
      ];

  return (
    <div>
      <PageHeader label="HR" title="KPIs">
        {/* This page is for Admin-level and managers, the same as the KPI import. */}
        <ImportButton type="kpis" />
      </PageHeader>
      <FolderTabs tabs={tabs} active={tab} onChange={setTab} />
      <TabFade tabKey={tab}>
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
          <KpiPeriodsPanel periods={periods} onPeriodsChange={handlePeriodsChange} isSuperAdmin={isSuperAdmin} kind="goals" />
        )}
        {tab === "discipline" && (
          <DisciplineScoringPanel
            periods={disciplinePeriods}
            employees={employees}
            isAdmin={isAdmin}
            periodId={disciplinePeriodId}
            employeeId={disciplineEmployeeId}
            onPeriodIdChange={setDisciplinePeriodId}
            onEmployeeIdChange={setDisciplineEmployeeId}
          />
        )}
        {tab === "discipline-periods" && isAdmin && (
          <KpiPeriodsPanel
            periods={disciplinePeriods}
            onPeriodsChange={handleDisciplinePeriodsChange}
            isSuperAdmin={isSuperAdmin}
            kind="discipline"
          />
        )}
      </TabFade>
    </div>
  );
}
