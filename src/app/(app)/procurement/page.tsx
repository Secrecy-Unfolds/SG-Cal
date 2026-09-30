import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { canAccessModule } from "@/lib/orgModules";
import { listProductsPage, listVendors } from "@/lib/procurement";
import { listPurchaseOrdersPage } from "@/lib/purchaseOrders";
import { listRequisitions } from "@/lib/purchaseRequisitions";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { loadOrgSnapshot } from "@/lib/orgHierarchy";
import { getRecordScopeForUser, getSiblingTeamCounts, getSiblingTeamIds, type RecordScope } from "@/lib/orgScope";
import { listProjectsWithTeams } from "@/lib/projects";
import ProcurementTabs from "@/components/procurement/ProcurementTabs";

export default async function ProcurementPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  const isAdmin = isAdminLevel(session.role);
  // Organization structure Phase 4 (0.2.18): a plain user whose Department
  // maps to "procurement" can view this page too — VIEW-only, every write
  // stays Admin-level-only (see ProcurementTabs' own isAdmin prop).
  if (!isAdmin && !(await canAccessModule(session, "procurement"))) redirect("/");

  // v4 per-record narrowing (lib/orgScope.ts). Purchase Orders and
  // Requisitions both scoped now — Products pick this up in a later
  // mechanical pass. Same `scope`/`snapshot` reused for both the record
  // filter and a Team Lead's sibling-Team summary below, computed once.
  const snapshot = isAdmin ? null : await loadOrgSnapshot();
  const scope: RecordScope = isAdmin || !snapshot ? { kind: "all" } : getRecordScopeForUser(snapshot, session.uid);

  const [products, vendors, purchaseOrders, requisitions, projects] = await Promise.all([
    listProductsPage(1, DEFAULT_PAGE_SIZE),
    listVendors(1, DEFAULT_PAGE_SIZE),
    listPurchaseOrdersPage(scope, 1, DEFAULT_PAGE_SIZE),
    listRequisitions(scope, 1, DEFAULT_PAGE_SIZE),
    listProjectsWithTeams(),
  ]);

  // A Team Lead sees an aggregate-only summary of sibling Teams in the
  // same Project — counts across both scoped tables, never row detail.
  const siblingTeamIds = snapshot ? getSiblingTeamIds(snapshot, session.uid) : [];
  const siblingCounts = await getSiblingTeamCounts(siblingTeamIds, ["purchase_orders", "purchase_requisitions"]);
  const allTeams = projects.flatMap((p) => p.teams);
  const siblingTeams = siblingTeamIds.map((id) => ({
    name: allTeams.find((t) => t.id === id)?.name ?? `Team #${id}`,
    count: siblingCounts.get(id) ?? 0,
  }));

  return (
    <ProcurementTabs
      products={products}
      vendors={vendors}
      purchaseOrders={purchaseOrders}
      requisitions={requisitions}
      projects={projects}
      siblingTeams={siblingTeams}
      actorId={session.uid}
      isAdmin={isAdmin}
    />
  );
}
