import Link from "next/link";
import { Building2, Users, UserCog } from "lucide-react";
import PageHeader from "@/components/hud/PageHeader";
import StatTile from "@/components/hud/StatTile";
import type { DepartmentRow } from "@/lib/orgDisplay";

export default function DirectorDashboardView({
  position,
  label,
  departments,
}: {
  position: string;
  label: string;
  departments: DepartmentRow[];
}) {
  const people = departments.reduce((sum, d) => sum + d.member_count, 0);
  const withManager = departments.filter((d) => d.manager_id !== null).length;

  return (
    <div>
      <PageHeader label="DIRECTOR" title={label}>
        <span className="text-xs text-black/40 dark:text-white/40 shrink-0">{position}</span>
      </PageHeader>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        <StatTile icon={Building2} value={departments.length} label="Departments" />
        <StatTile icon={Users} value={people} label="People" />
        <StatTile icon={UserCog} value={`${withManager} / ${departments.length}`} label="With a Manager" />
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
            {departments.map((d) => (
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
    </div>
  );
}
