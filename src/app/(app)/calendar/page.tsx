import { getSession } from "@/lib/auth";
import { isAdminLevel, listUsersBasic, type UserBasic, type UserRole } from "@/lib/users";
import { getSubordinateIds, loadOrgSnapshot } from "@/lib/orgHierarchy";
import CalendarView from "@/components/CalendarView";

// The people the calendar's filter can pick from — the same people GET
// /api/events lets this viewer see items for: everyone for Admin-level,
// otherwise themselves plus their subordinates. null (no filter at all) for
// someone with no subordinates, who only ever sees their own items.
async function filterPeopleFor(uid: number, role: UserRole): Promise<UserBasic[] | null> {
  const users = await listUsersBasic();
  if (isAdminLevel(role)) return users;
  const subordinateIds = new Set(getSubordinateIds(await loadOrgSnapshot(), uid));
  if (subordinateIds.size === 0) return null;
  return users.filter((u) => u.id === uid || subordinateIds.has(u.id));
}

export default async function CalendarPage() {
  const session = await getSession();

  return (
    <CalendarView
      currentUser={session ? { uid: session.uid, username: session.username, role: session.role } : null}
      filterPeople={session ? await filterPeopleFor(session.uid, session.role) : null}
    />
  );
}
