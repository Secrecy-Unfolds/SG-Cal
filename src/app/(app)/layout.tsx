import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { getUserById, isAdminLevel } from "@/lib/users";
import { getModuleKeysForUser } from "@/lib/orgModules";
import { listDepartmentsForUser } from "@/lib/org";
import { hasManagerialRole } from "@/lib/kpi";
import { getRadarContacts, isCeo } from "@/lib/radar";
import AppShell from "@/components/AppShell";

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

  // The account menu's "Projects": Admin-level, or a plain user with more
  // than one Department in reach (a Director over several) — the rule it has
  // had since v4. The sidebar's Department picker that used to compute this
  // (and each Department's dashboard access) moved to Organization →
  // Dashboards in 0.5.40, so only the count is needed here.
  const canSeeProjects = isAdminLevel(session.role) || (await listDepartmentsForUser(session.uid)).length > 1;

  return (
    <AppShell
      session={session}
      pictureUrl={user?.picture_url ?? null}
      radarContacts={radarContacts}
      moduleKeys={moduleKeys}
      canSeeKpis={canSeeKpis}
      canSeeProjects={canSeeProjects}
      canSeeRadar={session.role === "super_admin" || ceo}
    >
      {children}
    </AppShell>
  );
}
