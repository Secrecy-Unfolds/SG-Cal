import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { listDepartments } from "@/lib/org";
import { loadOrgSnapshot } from "@/lib/orgHierarchy";
import { canViewDashboard, dashboardViewer } from "@/lib/dashboardAccess";
import { divisionScope, isEmptyScope } from "@/lib/divisionScope";
import { getProjectSpend, listDivisionMembers } from "@/lib/divisions";
import { listInventoryItemsTaggedTo } from "@/lib/inventory";
import { listProjectsForDepartments } from "@/lib/projects";
import { canAccessModule } from "@/lib/orgModules";
import { CHIEF_OFFICERS, divisionBySlug } from "@/lib/orgDisplay";
import NotAvailable from "@/components/hud/NotAvailable";
import DivisionView, {
  type DivisionDepartmentOption,
  type DivisionItem,
  type DivisionProject,
} from "@/components/departments/DivisionView";

// One page per division (lib/orgDisplay.ts's DIVISIONS): Engineering, and
// Software & AI. It stands in for the 27 Department rows and 7 Director
// groups those two used to take in the sidebar (docs/erp-v6-roadmap.md).
// Each viewer sees only their own part of it, by the dashboard rule
// (lib/divisionScope.ts); with no part at all they get "Not available".
export default async function DivisionPage({ params }: { params: { slug: string } }) {
  const session = await getSession();
  if (!session) redirect("/login");

  const division = divisionBySlug(params.slug);
  if (!division) notFound();

  const departments = (await listDepartments()).filter((d) => d.chief_officer === division.chiefOfficer);
  const snapshot = await loadOrgSnapshot();
  const viewer = dashboardViewer(session);
  const scope = divisionScope(snapshot, viewer, departments.map((d) => d.id));
  if (isEmptyScope(scope)) return <NotAvailable />;

  const visibleProjectIds = new Set(scope.projectIds);
  const [members, inventoryRows, canOpenInventory, projectRows, spend] = await Promise.all([
    listDivisionMembers(scope),
    listInventoryItemsTaggedTo(scope),
    canAccessModule(session, "inventory"),
    listProjectsForDepartments(departments.map((d) => d.id)),
    getProjectSpend(scope.projectIds),
  ]);
  // Budget vs. spent: only spend in the Project's own currency counts toward
  // what's left; any other currency is listed beside it, never converted.
  const projects: DivisionProject[] = projectRows
    .filter((p) => visibleProjectIds.has(p.id))
    .map((p) => {
      const byCurrency = spend.get(p.id) ?? new Map<string, number>();
      return {
        id: p.id,
        name: p.name,
        href: `/departments/${p.department_id}/projects/${p.id}`,
        department_id: p.department_id,
        department_name: p.department_name,
        status: p.status,
        head: p.project_head_username,
        budget: p.budget === null ? null : parseFloat(p.budget),
        currency: p.currency,
        spent: byCurrency.get(p.currency) ?? 0,
        other_spend: [...byCurrency]
          .filter(([currency]) => currency !== p.currency)
          .map(([currency, amount]) => ({ currency, amount })),
      };
    });
  // Only what the page shows, as plain values for the client component.
  const items: DivisionItem[] = inventoryRows.map((i) => ({
    id: i.id,
    name: i.name,
    asset_type: i.asset_type,
    quantity: i.quantity,
    quantity_unit: i.quantity_unit,
    value: i.current_value ?? i.purchase_cost,
    currency: i.currency,
    department_id: i.department_id,
    tagged_to:
      i.project_name && i.team_name
        ? `${i.project_name} › ${i.team_name}`
        : i.project_name ?? i.team_name ?? i.department_name ?? "",
    location: i.facility_name ?? i.location,
  }));

  // The filter lists the Departments this viewer has anything in: the ones
  // they can open, plus the ones their visible Projects/Teams sit in.
  const relevant = new Set(scope.departmentIds);
  for (const id of scope.projectIds) {
    const project = snapshot.projects.get(id);
    if (project) relevant.add(project.departmentId);
  }
  for (const id of scope.teamIds) {
    const project = snapshot.projects.get(snapshot.teams.get(id)?.projectId ?? -1);
    if (project) relevant.add(project.departmentId);
  }
  const openDepartments = new Set(scope.departmentIds);
  const departmentOptions: DivisionDepartmentOption[] = departments
    .filter((d) => relevant.has(d.id))
    .map((d) => ({ id: d.id, name: d.name, directorPosition: d.director_position, canOpen: openDepartments.has(d.id) }));

  // The old pages stay; the ones this viewer may open are linked from here.
  const positions = [...new Set(departments.map((d) => d.director_position).filter((p): p is string => p !== null))].sort();
  const openDirectorPositions = positions.filter((position) =>
    canViewDashboard(snapshot, viewer, {
      kind: "director",
      departmentIds: departments.filter((d) => d.director_position === position).map((d) => d.id),
    })
  );
  const chief = CHIEF_OFFICERS.find((c) => c.title === division.chiefOfficer);
  const chiefHref =
    chief && canViewDashboard(snapshot, viewer, { kind: "chief_officer", position: chief.title })
      ? `/chief-officers/${chief.slug}`
      : null;

  return (
    <DivisionView
      label={division.label}
      chiefOfficer={division.chiefOfficer}
      chiefHref={chiefHref}
      departments={departmentOptions}
      openDirectorPositions={openDirectorPositions}
      members={members}
      items={items}
      inventoryHref={canOpenInventory ? "/inventory" : null}
      projects={projects}
    />
  );
}
