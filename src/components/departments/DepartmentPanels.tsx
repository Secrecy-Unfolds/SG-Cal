import Link from "next/link";
import SectionLabel from "@/components/hud/SectionLabel";
import PanelChart from "@/components/hud/PanelChart";
import type { DepartmentPanel } from "@/lib/departmentDashboards";

// The department's custom panels, one card per module or project set it has.
export default function DepartmentPanels({ panels, label = "Department figures" }: { panels: DepartmentPanel[]; label?: string }) {
  if (panels.length === 0) return null;
  return (
    <div className="mt-8">
      <SectionLabel>{label}</SectionLabel>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {panels.map((panel) => (
          <div key={panel.title} className="rounded-2xl border border-black/5 dark:border-white/10 p-4 bg-white dark:bg-neutral-900">
            <div className="flex items-baseline justify-between mb-3">
              {panel.href ? (
                <Link href={panel.href} className="text-sm font-semibold text-accent dark:text-blue-300 hover:underline">
                  {panel.title}
                </Link>
              ) : (
                <h3 className="text-sm font-semibold">{panel.title}</h3>
              )}
            </div>
            <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {panel.stats.map((s) => (
                <div key={s.label}>
                  <dt className="text-xs text-black/40 dark:text-white/40 uppercase tracking-wide">{s.label}</dt>
                  <dd className="text-sm font-medium tabular-nums">{s.value}</dd>
                </div>
              ))}
            </dl>
            {panel.chart && <PanelChart type={panel.chart.type} points={panel.chart.points} valueLabel={panel.chart.valueLabel} />}
          </div>
        ))}
      </div>
    </div>
  );
}
