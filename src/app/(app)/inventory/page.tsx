import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { canAccessModule } from "@/lib/orgModules";
import { listInventoryItemsPage } from "@/lib/inventory";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import InventoryListClient from "@/components/inventory/InventoryListClient";

export default async function InventoryPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  const isAdmin = isAdminLevel(session.role);
  // Organization structure Phase 4 (0.2.19): a plain user whose Department
  // maps to "inventory" can view this page too — VIEW-only.
  if (!isAdmin && !(await canAccessModule(session, "inventory"))) redirect("/");

  const initial = await listInventoryItemsPage(1, DEFAULT_PAGE_SIZE);
  return <InventoryListClient initial={initial} isAdmin={isAdmin} />;
}
