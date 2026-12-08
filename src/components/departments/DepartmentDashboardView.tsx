import Link from "next/link";
import { Boxes, Landmark, Package, ShoppingCart, UserCog, Users, Wallet } from "lucide-react";
import PageHeader from "@/components/hud/PageHeader";
import StatTile from "@/components/hud/StatTile";
import type { DepartmentRow } from "@/lib/orgDisplay";
import type { ModuleKey } from "@/lib/orgModulesDisplay";
import { MODULE_KEYS, MODULE_LABELS } from "@/lib/orgModulesDisplay";
import { PROJECT_STATUS_BADGE_CLASS, PROJECT_STATUS_LABELS, type ProjectRow } from "@/lib/projectDisplay";

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xs text-black/40 dark:text-white/40 uppercase tracking-wide">{label}</div>
      <div className="text-sm">{value || "—"}</div>
    </div>
  );
}

const MODULE_ICONS: Record<ModuleKey, typeof Package> = {
  procurement: Package,
  inventory: Boxes,
  accounting: Wallet,
  hr: UserCog,
  sales: ShoppingCart,
  relations: Landmark,
};

const MODULE_HREF: Record<ModuleKey, string> = {
  procurement: "/procurement",
  inventory: "/inventory",
  accounting: "/accounting",
  hr: "/hr",
  sales: "/sales",
  relations: "/relations",
};

export default function DepartmentDashboardView({
  department,
  projects,
  isAdmin,
}: {
  department: DepartmentRow;
  projects: ProjectRow[];
  isAdmin: boolean;
}) {
  const modules = MODULE_KEYS.filter((key) => department.module_keys.includes(key));

  return (
    <div>
      <PageHeader label="DEPARTMENT" title={department.name}>
        {isAdmin && (
          <Link
            href="/organization"
            className="text-xs text-accent dark:text-blue-300 hover:underline shrink-0"
          >
            Manage in Organization →
          </Link>
        )}
      </PageHeader>

      <div className="rounded-2xl border border-black/5 dark:border-white/10 p-4 mb-6 bg-white dark:bg-neutral-900">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
          <Field label="Manager" value={department.manager_username ?? ""} />
          <Field label="Director" value={department.director_username ?? ""} />
          <Field label="People" value={String(department.member_count)} />
        </div>
        {department.description && (
          <p className="text-sm mt-4 whitespace-pre-wrap">{department.description}</p>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-8">
        <StatTile icon={Users} value={department.member_count} label="People" />
        <StatTile icon={Package} value={projects.length} label="Projects" />
      </div>

      {modules.length > 0 && (
        <>
          <h2 className="font-heading font-semibold text-base uppercase tracking-wide mb-2">Modules</h2>
          <div className="flex flex-wrap gap-2 mb-8">
            {modules.map((key) => {
              const Icon = MODULE_ICONS[key];
              return (
                <Link
                  key={key}
                  href={MODULE_HREF[key]}
                  className="inline-flex items-center gap-2 rounded-xl border border-black/5 dark:border-white/10 bg-white dark:bg-neutral-900 px-3 py-2 text-sm hover:border-accent/40"
                >
                  <Icon size={16} className="text-accent dark:text-blue-300" />
                  {MODULE_LABELS[key]}
                </Link>
              );
            })}
          </div>
        </>
      )}

      <h2 className="font-heading font-semibold text-base uppercase tracking-wide mb-2">Projects</h2>
      {projects.length === 0 ? (
        <p className="text-sm text-black/50 dark:text-white/50">No projects in this Department yet.</p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {projects.map((p) => (
            <Link
              key={p.id}
              href={`/departments/${department.id}/projects/${p.id}`}
              className="rounded-xl border border-black/5 dark:border-white/10 bg-white dark:bg-neutral-900 p-4 hover:border-accent/40"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="text-sm font-semibold truncate">{p.name}</div>
                <span
                  className={`shrink-0 text-[10px] font-semibold uppercase tracking-wide rounded-full px-2 py-0.5 ${PROJECT_STATUS_BADGE_CLASS[p.status]}`}
                >
                  {PROJECT_STATUS_LABELS[p.status]}
                </span>
              </div>
              <div className="text-xs text-black/50 dark:text-white/50 mt-2">
                {p.team_count} team{p.team_count === 1 ? "" : "s"} · {p.member_count} people
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
