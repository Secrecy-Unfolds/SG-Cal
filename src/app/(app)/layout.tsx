import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { getUserById, isAdminLevel } from "@/lib/users";
import { listAllAttendance } from "@/lib/hr";
import { getModuleKeysForUser } from "@/lib/orgModules";
import { getDepartmentById, getMyDepartmentId, listDepartments, listDepartmentsDirectedBy } from "@/lib/org";
import { hasManagerialRole } from "@/lib/kpi";
import { toMuscatDateInput } from "@/lib/time";
import AppShell from "@/components/AppShell";
import packageJson from "../../../package.json";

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

  // Radar-background "contacts" — org-wide attendance count, same
  // admin-level gate Dashboard already uses for this exact figure (plain
  // users still get the radar scope, just without the blip count).
  let presentCount = 0;
  if (isAdminLevel(session.role)) {
    const todayKey = toMuscatDateInput(new Date());
    const attendance = await listAllAttendance();
    presentCount = new Set(
      attendance.filter((a) => a.work_date === todayKey).map((a) => a.user_id)
    ).size;
  }

  // Organization structure Phase 4 (0.2.18): the modules this person's own
  // Department maps to — Admin-level never needs this (they see everything
  // via NAV_ITEMS' own isAdmin bypass), so skip the query for them.
  const moduleKeys = isAdminLevel(session.role) ? [] : await getModuleKeysForUser(session.uid);

  // "KPIs" nav item: Admin-level always sees it; a plain user only if they
  // hold a role that places someone directly under them.
  const canSeeKpis = isAdminLevel(session.role) ? true : await hasManagerialRole(session.uid);

  // v4 Department-scoped navigation: the Department switcher's candidate
  // list. Admin-level gets every Department (a real switcher). A plain user
  // gets their own Department (if any) plus every Department they Direct —
  // a Director isn't placed in a Department themselves, so without the
  // second half a Director's directed Departments would never appear here
  // even after the dashboard/module access fixes let them reach it by URL.
  // AppShell renders this as a fixed label only when there's exactly one.
  const departments = isAdminLevel(session.role)
    ? await listDepartments()
    : await (async () => {
        const [myDepartmentId, directed] = await Promise.all([
          getMyDepartmentId(session.uid),
          listDepartmentsDirectedBy(session.uid),
        ]);
        const own = myDepartmentId !== null ? await getDepartmentById(myDepartmentId) : null;
        const all = own ? [own, ...directed] : directed;
        const seen = new Set<number>();
        return all.filter((d) => (seen.has(d.id) ? false : (seen.add(d.id), true)));
      })();

  return (
    <AppShell
      session={session}
      pictureUrl={user?.picture_url ?? null}
      presentCount={presentCount}
      appVersion={packageJson.version}
      moduleKeys={moduleKeys}
      departments={departments}
      canSeeKpis={canSeeKpis}
    >
      {children}
    </AppShell>
  );
}
