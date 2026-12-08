"use client";

import { useState } from "react";
import DepartmentsClient from "@/components/organization/DepartmentsClient";
import JobTitlesClient from "@/components/organization/JobTitlesClient";
import FacilitiesClient from "@/components/organization/FacilitiesClient";
import OrgChartClient from "@/components/organization/OrgChartClient";
import TeamsManager from "@/components/projects/TeamsManager";
import PageHeader from "@/components/hud/PageHeader";
import FolderTabs from "@/components/hud/FolderTabs";
import Link from "next/link";
import { CHIEF_OFFICERS, type DepartmentRow, type FacilityRow, type JobTitleRow, type OrgChartNode } from "@/lib/orgDisplay";
import type { TeamRow } from "@/lib/projectDisplay";
import type { PaginatedResult } from "@/lib/pagination";
import TabFade from "@/components/hud/TabFade";
import DashboardDirectoryPanel from "@/components/organization/DashboardDirectoryPanel";
import type { DashboardDirectory } from "@/lib/dashboardDirectory";

type Tab = "dashboards" | "departments" | "titles" | "facilities" | "teams" | "chart";

export default function OrganizationTabs({
  departmentsInitial,
  titles,
  facilities,
  users,
  teams,
  projects,
  roots,
  unplaced,
  dashboardLinks,
  directory,
  isSuperAdmin = false,
}: {
  departmentsInitial: PaginatedResult<DepartmentRow>;
  titles: JobTitleRow[];
  facilities: FacilityRow[];
  users: { id: number; username: string }[];
  teams: TeamRow[];
  projects: { id: number; name: string }[];
  roots: OrgChartNode[];
  unplaced: OrgChartNode[];
  // The CEO / Chief Officer dashboards this viewer may open.
  dashboardLinks: { ceo: boolean; chiefOfficerSlugs: string[] };
  // The Division / Director / Department / Project / Team dashboards this
  // viewer may open (lib/dashboardDirectory.ts) — the sidebar's old picker.
  directory: DashboardDirectory;
  // 0.5.87 (F1): only the Super Admin sets a Department's module levels.
  isSuperAdmin?: boolean;
}) {
  const chiefLinks = CHIEF_OFFICERS.filter((c) => dashboardLinks.chiefOfficerSlugs.includes(c.slug));
  // Dashboards first (0.5.40): picking a Department's dashboard happens
  // here now, not in the sidebar.
  const [tab, setTab] = useState<Tab>("dashboards");

  const tabs: { key: Tab; label: string }[] = [
    { key: "dashboards", label: "Dashboards" },
    { key: "departments", label: "Departments" },
    { key: "titles", label: "Job Titles" },
    { key: "facilities", label: "Facilities" },
    { key: "teams", label: "Teams" },
    { key: "chart", label: "Org Chart" },
  ];

  return (
    <div>
      <PageHeader label="ORGANIZATION" title="Organization" />
      {(dashboardLinks.ceo || chiefLinks.length > 0) && (
        <div className="flex flex-wrap gap-2 mb-4 text-xs">
          {dashboardLinks.ceo && (
            <Link
              href="/ceo"
              className="px-3 py-1.5 rounded-lg border border-black/10 dark:border-white/10 text-accent dark:text-blue-300 hover:bg-black/[0.03] dark:hover:bg-white/5"
            >
              CEO overview
            </Link>
          )}
          {chiefLinks.length > 0 && (
            <span className="text-black/40 dark:text-white/40 uppercase tracking-wide self-center mr-1">Chief Officers</span>
          )}
          {chiefLinks.map((c) => (
            <Link
              key={c.slug}
              href={`/chief-officers/${c.slug}`}
              className="px-3 py-1.5 rounded-lg border border-black/10 dark:border-white/10 text-accent dark:text-blue-300 hover:bg-black/[0.03] dark:hover:bg-white/5"
            >
              {c.title}
            </Link>
          ))}
        </div>
      )}
      <FolderTabs tabs={tabs} active={tab} onChange={setTab} />
      <TabFade tabKey={tab}>
        {tab === "dashboards" && <DashboardDirectoryPanel directory={directory} />}
        {tab === "departments" && <DepartmentsClient initial={departmentsInitial} users={users} isSuperAdmin={isSuperAdmin} />}
        {tab === "titles" && <JobTitlesClient titles={titles} />}
        {tab === "facilities" && <FacilitiesClient facilities={facilities} />}
        {tab === "teams" && <TeamsManager teams={teams} projects={projects} users={users} isAdmin />}
        {tab === "chart" && <OrgChartClient roots={roots} unplaced={unplaced} />}
      </TabFade>
    </div>
  );
}
