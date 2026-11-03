import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { getUserById, isAdminLevel } from "@/lib/users";
import { getModuleKeysForUser } from "@/lib/orgModules";
import { listDepartments, listDepartmentsForUser } from "@/lib/org";
import { hasManagerialRole } from "@/lib/kpi";
import { getRadarContacts, isCeo } from "@/lib/radar";
import { loadOrgSnapshot } from "@/lib/orgHierarchy";
import { canViewDashboard, dashboardViewer, type DashboardTarget } from "@/lib/dashboardAccess";
import AppShell, { type SidebarDashboardAccess } from "@/components/AppShell";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  if (!session) redirect("/login");
  // Reset by a Super Admin while this session was already open: the token
  // predates the flag, so the middleware lets it through — catch it here.
  if (session.mcp) redirect("/change-password");

  // Fetched fresh per request (not stored in the session token itself) so
  // a just-uploaded avatar shows up without needing to re-login — unlike
  // username/role, which the session token snapshots at login time.
  const user = await getUserById(session.uid);

  // Radar-background "contacts" — one dot per person checked in today,
  // placed by hierarchy. Admin-level (the same gate Dashboard uses for the
  // checked-in figure) plus the CEO; everyone else gets the radar scope
  // with no dots.
  const ceo = await isCeo(session.uid);
  const radarContacts = isAdminLevel(session.role) || ceo ? await getRadarContacts() : [];

  // Organization structure Phase 4 (0.2.18): the modules this person's own
  // Department maps to — Admin-level never needs this (they see everything
  // via NAV_ITEMS' own isAdmin bypass), so skip the query for them.
  const moduleKeys = isAdminLevel(session.role) ? [] : await getModuleKeysForUser(session.uid);

  // "KPIs" nav item: Admin-level always sees it; a plain user only if they
  // hold a role that places someone directly under them.
  const canSeeKpis = isAdminLevel(session.role) ? true : await hasManagerialRole(session.uid);

  // v4 Department-scoped navigation: the Department switcher's candidate
  // list. A plain user gets their own Department plus the ones above it in
  // their reach (lib/org.ts's listDepartmentsForUser). Admin-level starts
  // from every Department, but — dashboards being the CEO's / Super Admin's
  // / your own branch's only (lib/dashboardAccess.ts) — keeps one only if
  // there's something in it for them: its dashboard, one of its modules
  // (their module access is unchanged), or a Project/Team dashboard in it.
  // AppShell renders this as a fixed label only when there's exactly one.
  const snapshot = await loadOrgSnapshot();
  const viewer = dashboardViewer(session);
  const can = (target: DashboardTarget) => canViewDashboard(snapshot, viewer, target);
  // Where a Department's own dashboard is closed to them, the first Project
  // or Team dashboard in it they may open — so picking it lands somewhere.
  const firstOpenableInside = (departmentId: number): string | null => {
    for (const project of snapshot.projects.values()) {
      if (project.departmentId !== departmentId) continue;
      const projectHref = `/departments/${departmentId}/projects/${project.id}`;
      if (can({ kind: "project", projectId: project.id })) return projectHref;
      for (const team of snapshot.teams.values()) {
        if (team.projectId === project.id && can({ kind: "team", teamId: team.id })) return `${projectHref}/teams/${team.id}`;
      }
    }
    return null;
  };
  const candidates = isAdminLevel(session.role) ? await listDepartments() : await listDepartmentsForUser(session.uid);
  const dashboardAccess: SidebarDashboardAccess = { departmentIds: [], directorPositions: [], fallbackHref: {} };
  const departments = candidates.filter((d) => {
    if (can({ kind: "department", departmentId: d.id })) {
      dashboardAccess.departmentIds.push(d.id);
      return true;
    }
    const inside = firstOpenableInside(d.id);
    if (inside) dashboardAccess.fallbackHref[d.id] = inside;
    return !isAdminLevel(session.role) || inside !== null || d.module_keys.length > 0;
  });
  const positions = new Set(departments.map((d) => d.director_position).filter((p): p is string => p !== null));
  for (const position of positions) {
    const departmentIds = candidates.filter((d) => d.director_position === position).map((d) => d.id);
    if (can({ kind: "director", departmentIds })) dashboardAccess.directorPositions.push(position);
  }

  return (
    <AppShell
      session={session}
      pictureUrl={user?.picture_url ?? null}
      radarContacts={radarContacts}
      moduleKeys={moduleKeys}
      departments={departments}
      dashboardAccess={dashboardAccess}
      canSeeKpis={canSeeKpis}
      canSeeRadar={session.role === "super_admin" || ceo}
    >
      {children}
    </AppShell>
  );
}
