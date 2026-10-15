import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { canAccessModule } from "@/lib/orgModules";
import { listInventoryItemsPage } from "@/lib/inventory";
import { listFacilities } from "@/lib/facilities";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { loadOrgSnapshot } from "@/lib/orgHierarchy";
import { getRecordScopeForUser, getSiblingTeamCounts, getSiblingTeamIds, type RecordScope } from "@/lib/orgScope";
import { listProjectsWithTeams } from "@/lib/projects";
import { listDepartments } from "@/lib/org";
import { getEmployeeDetails } from "@/lib/hr";
import InventoryListClient from "@/components/inventory/InventoryListClient";

export default async function InventoryPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  const isAdmin = isAdminLevel(session.role);
  // Organization structure Phase 4 (0.2.19): a plain user whose Department
  // maps to "inventory" can view this page too — VIEW-only.
  if (!isAdmin && !(await canAccessModule(session, "inventory"))) redirect("/");

  // v4 per-record narrowing (lib/orgScope.ts) — same computation as the
  // Procurement page/GET /api/purchase-orders. `snapshot` reused for both
  // the record filter and a Team Lead's sibling-Team summary below.
  const snapshot = isAdmin ? null : await loadOrgSnapshot();
  const scope: RecordScope = isAdmin || !snapshot ? { kind: "all" } : getRecordScopeForUser(snapshot, session.uid);

  const [initial, projects, facilities, departments, myDetails] = await Promise.all([
    listInventoryItemsPage(scope, 1, DEFAULT_PAGE_SIZE),
    listProjectsWithTeams(),
    listFacilities(),
    listDepartments(),
    getEmployeeDetails(session.uid),
  ]);

  // A Team Lead sees an aggregate-only summary of sibling Teams in the
  // same Project — counts only, never row detail.
  const siblingTeamIds = snapshot ? getSiblingTeamIds(snapshot, session.uid) : [];
  const siblingCounts = await getSiblingTeamCounts(siblingTeamIds, ["inventory_items"]);
  const allTeams = projects.flatMap((p) => p.teams);
  const siblingTeams = siblingTeamIds.map((id) => ({
    name: allTeams.find((t) => t.id === id)?.name ?? `Team #${id}`,
    count: siblingCounts.get(id) ?? 0,
  }));

  return (
    <InventoryListClient
      initial={initial}
      projects={projects}
      departments={departments}
      myDepartmentId={myDetails?.department_id ?? null}
      facilities={facilities}
      siblingTeams={siblingTeams}
      isAdmin={isAdmin}
    />
  );
}
