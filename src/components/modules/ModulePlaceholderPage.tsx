import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { MODULE_GROUPS, erpModuleByKey } from "@/lib/modules/registry";
import PageHeader from "@/components/hud/PageHeader";
import SectionLabel from "@/components/hud/SectionLabel";
import { HudFrame } from "@/components/hud/HudFrame";

const CARD = "bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-2xl p-4";

// A planned module's page (docs/erp-v6-roadmap.md, "ERP modules", step 1):
// the skeleton's stand-in until the module is built. It says what the module
// will hold and links to where related work lives today. No made-up data and
// no forms. Admin-level only, like the module's sidebar entry; anyone else
// gets "not found" (Data security rule 3), whatever they type in the address.
export default async function ModulePlaceholderPage({ moduleKey }: { moduleKey: string }) {
  const session = await getSession();
  if (!session) redirect("/login");
  const erpModule = erpModuleByKey(moduleKey);
  if (!erpModule || erpModule.status !== "planned" || !isAdminLevel(session.role)) notFound();

  const group = MODULE_GROUPS.find((g) => g.key === erpModule.group);
  const Icon = erpModule.icon;

  return (
    <div>
      <PageHeader label={group ? group.label.toUpperCase() : "MODULE"} title={erpModule.label}>
        <span className="shrink-0 text-[10px] font-mono font-semibold uppercase tracking-wide rounded-full px-2.5 py-1 bg-amber-500/10 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
          Planned
        </span>
      </PageHeader>

      <HudFrame corners="tl-br" className={`${CARD} mb-6`}>
        <div className="flex items-start gap-3">
          <Icon size={22} className="shrink-0 mt-0.5 text-accent" />
          <div className="min-w-0">
            <p className="text-sm">{erpModule.purpose}</p>
            <p className="mt-1 text-xs text-black/50 dark:text-white/50">Owner: {erpModule.owner}</p>
          </div>
        </div>
      </HudFrame>

      <SectionLabel className="mb-2">Planned sections</SectionLabel>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 mb-6">
        {erpModule.sections.map((section) => (
          <div
            key={section}
            className="rounded-xl border border-dashed border-black/10 dark:border-white/15 px-4 py-3 text-sm text-black/60 dark:text-white/60"
          >
            {section}
          </div>
        ))}
      </div>

      {erpModule.related && erpModule.related.length > 0 && (
        <>
          <SectionLabel className="mb-2">Related work today</SectionLabel>
          <ul className="mb-6 space-y-1 text-sm">
            {erpModule.related.map((r) => (
              <li key={r.href}>
                <Link href={r.href} className="text-accent dark:text-blue-300 hover:underline">
                  {r.label} →
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}

      <p className="text-xs text-black/40 dark:text-white/40">
        Not built yet. Each module is scoped with you before it&rsquo;s built; see the ERP modules plan.
        Only Admin-level users see planned modules.
      </p>
    </div>
  );
}
