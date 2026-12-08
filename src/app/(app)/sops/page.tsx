import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { getModuleKeysForUser } from "@/lib/orgModules";
import { ERP_MODULES, MODULE_GROUPS, canOpenErpModule } from "@/lib/modules/registry";
import { sopsForModule } from "@/lib/sops";
import { SOP_AREAS, SOP_AREA_GROUP } from "@/lib/sops/areas";
import SopsClient, { type SopModuleView } from "@/components/sops/SopsClient";

export const metadata: Metadata = { title: "SOPs" };

// Standard operating procedures (0.5.106, docs/erp-v6-roadmap.md "SOPs"),
// linked from /hidden-links. Every module is listed; a module's SOPs are
// sent only to someone who can open that module (Admin-level: all), so the
// page shows nobody how a module they can't use works.
export default async function SopsPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  const viewer = { isAdmin: isAdminLevel(session.role), moduleKeys: await getModuleKeysForUser(session.uid) };

  // 0.5.108: the pages outside the module list come first ("Everyday pages").
  const areas: SopModuleView[] = SOP_AREAS.map((a) => {
    const open = a.access === "everyone" || viewer.isAdmin;
    return { key: a.key, label: a.label, group: SOP_AREA_GROUP, state: open ? "open" : "locked", sops: open ? a.sops : null };
  });

  const modules: SopModuleView[] = ERP_MODULES.map((m) => {
    const sops = sopsForModule(m.key);
    const open = canOpenErpModule(m, viewer);
    return {
      key: m.key,
      label: m.label,
      group: MODULE_GROUPS.find((g) => g.key === m.group)?.label ?? "",
      state: !sops ? "unwritten" : open ? "open" : "locked",
      sops: sops && open ? sops : null,
    };
  });

  return <SopsClient modules={[...areas, ...modules]} />;
}
