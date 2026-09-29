import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { isAdminLevel, listUsers, listUsersPage } from "@/lib/users";
import {
  getLeaveBalancesForAll,
  listAllAttendancePage,
  listAllLeaveRequestsPage,
  listEmployeesWithDetails,
  listPublicHolidays,
  listPublicHolidaysPage,
} from "@/lib/hr";
import { canAccessModule } from "@/lib/orgModules";
import { DEFAULT_PAGE_SIZE, type PaginatedResult } from "@/lib/pagination";
import type { UserSummary } from "@/lib/users";
import HRTabs from "@/components/hr/HRTabs";

export default async function HRPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  const isAdmin = isAdminLevel(session.role);
  // Organization structure Phase 4 (0.2.18): a plain user whose Department
  // maps to "hr" can view this page too, but VIEW-only — and only the
  // Leave Requests / Attendance / Public Holidays tabs. The Employees tab
  // (full HR records, including Phase 5's sensitive fields) stays
  // Admin-level-only deliberately: department-module access is a coarser
  // rule than Phase 5's self/Admin/hierarchical-superior rule, and
  // widening it here would leak Civil ID/Passport/salary/etc. to anyone
  // in the HR department, not just an actual superior — see docs/handover.md.
  if (!isAdmin && !(await canAccessModule(session, "hr"))) redirect("/");

  const [users, usersPage, employees, leaveRequestsPage, attendancePage, holidays, holidaysPage, balances] =
    await Promise.all([
      isAdmin ? listUsers() : Promise.resolve([]),
      isAdmin
        ? listUsersPage(undefined, 1, DEFAULT_PAGE_SIZE)
        : Promise.resolve<PaginatedResult<UserSummary>>({ rows: [], total: 0 }),
      isAdmin ? listEmployeesWithDetails() : Promise.resolve([]),
      listAllLeaveRequestsPage(1, DEFAULT_PAGE_SIZE),
      listAllAttendancePage(1, DEFAULT_PAGE_SIZE),
      // Full, unpaginated — LeaveRequestsAdminClient's own day-count math
      // needs every holiday, not just one page (PublicHolidaysClient's row
      // list gets its own paginated fetch below, holidaysPage).
      listPublicHolidays(),
      listPublicHolidaysPage(1, DEFAULT_PAGE_SIZE),
      isAdmin ? getLeaveBalancesForAll() : Promise.resolve({}),
    ]);

  return (
    <HRTabs
      users={users}
      usersPage={usersPage}
      employees={employees}
      leaveRequestsPage={leaveRequestsPage}
      attendancePage={attendancePage}
      holidays={holidays}
      holidaysPage={holidaysPage}
      balances={balances}
      actorRole={session.role}
      actorUid={session.uid}
      isAdmin={isAdmin}
    />
  );
}
