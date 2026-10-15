import Link from "next/link";
import { Building2, Users, UserCog } from "lucide-react";
import PageHeader from "@/components/hud/PageHeader";
import StatTile from "@/components/hud/StatTile";
import SectionLabel from "@/components/hud/SectionLabel";
import PanelChart from "@/components/hud/PanelChart";
import DepartmentPanels from "@/components/departments/DepartmentPanels";
import type { DepartmentRow } from "@/lib/orgDisplay";
import { directorLabel } from "@/lib/orgDisplay";
import type { DepartmentPanel } from "@/lib/departmentDashboards";

export default function ChiefOfficerDashboardView({
  title,
  departments,
  panels,
}: {
  title: string;
  departments: DepartmentRow[];
  // Org-hierarchy dashboard redesign — the real rollup across every
  // Department under every Director this Chief Officer owns.
  panels: DepartmentPanel[];
}) {
  const people = departments.reduce((sum, d) => sum + d.member_count, 0);
  const withManager = departments.filter((d) => d.manager_id !== null).length;

  // Departments grouped under their Director position, in the order they appear.
  const groups = new Map<string, DepartmentRow[]>();
  for (const d of departments) {
    const key = d.director_position ?? "Unassigned";
    groups.set(key, [...(groups.get(key) ?? []), d]);
  }
  const directorCount = [...groups.keys()].filter((k) => k !== "Unassigned").length;
  const directorChart = [...groups.entries()]
    .filter(([position]) => position !== "Unassigned")
    .map(([position, rows]) => ({ label: directorLabel(position), value: rows.reduce((sum, d) => sum + d.member_count, 0) }));

  return (
    <div>
      <PageHeader label="CHIEF OFFICER" title={title} />

      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 mb-6">
        <StatTile icon={UserCog} value={directorCount} label="Directors" />
        <StatTile icon={Building2} value={departments.length} label="Departments" />
        <StatTile icon={Users} value={people} label="People" />
        <StatTile icon={UserCog} value={`${withManager} / ${departments.length}`} label="With a Manager" />
      </div>

      {directorChart.length > 1 && (
        <>
          <SectionLabel>People per director</SectionLabel>
          <div className="rounded-2xl border border-black/5 dark:border-white/10 p-4 mb-6 bg-white dark:bg-neutral-900">
            <PanelChart type="bar" points={directorChart} valueLabel="people" />
          </div>
        </>
      )}

      {[...groups.entries()].map(([position, rows]) => (
        <section key={position} className="mb-6">
          <div className="flex items-baseline justify-between mb-2">
            {position === "Unassigned" ? (
              <h2 className="text-sm font-semibold">Unassigned</h2>
            ) : (
              <Link
                href={`/directors/${encodeURIComponent(position)}`}
                className="text-sm font-semibold text-accent dark:text-blue-300 hover:underline"
              >
                {directorLabel(position)}
              </Link>
            )}
            <span className="text-xs text-black/40 dark:text-white/40">
              {rows.length} {rows.length === 1 ? "department" : "departments"}
            </span>
          </div>
          <div className="rounded-2xl border border-black/5 dark:border-white/10 overflow-hidden bg-white dark:bg-neutral-900">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-black/40 dark:text-white/40">
                <tr>
                  <th className="px-4 py-3">Department</th>
                  <th className="px-4 py-3">Manager</th>
                  <th className="px-4 py-3 text-right">People</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((d) => (
                  <tr key={d.id} className="border-t border-black/5 dark:border-white/10">
                    <td className="px-4 py-3">
                      <Link href={`/departments/${d.id}`} className="text-accent dark:text-blue-300 hover:underline">
                        {d.name}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-black/60 dark:text-white/60">{d.manager_username ?? "—"}</td>
                    <td className="px-4 py-3 text-right">{d.member_count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}

      <DepartmentPanels panels={panels} label="Combined figures (all departments)" />
    </div>
  );
}
