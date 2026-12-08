import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { canAccessModule } from "@/lib/orgModules";
import {
  createLeaveRequest,
  getLeaveBalance,
  listAllLeaveRequests,
  listAllLeaveRequestsPage,
  listLeaveRequestsForUser,
  listPublicHolidays,
} from "@/lib/hr";
import { countLeaveDays, countLeaveDaysInYear } from "@/lib/hrDisplay";
import { sendMailInBackground, getAdminLevelRecipientEmails } from "@/lib/mailer";
import { leaveRequestSubmittedEmail } from "@/lib/hrEmailTemplates";
import { withSaveKey } from "@/lib/saveKeyServer";
import { isLeaveType } from "@/lib/payrollDisplay";

export const runtime = "nodejs";

// Own requests by default (used by the self-service Profile card, for
// anyone regardless of role — an Admin has their own leave requests too);
// ?scope=all (Admin-level, or HR-module viewer) returns everyone's, for the
// /hr management page. Same shape as GET /api/hr/attendance: within
// scope=all, no `page` param returns the full list (unchanged); with
// `page`/`pageSize` it's the /hr Leave Requests tab's server-paginated table.
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const scope = searchParams.get("scope");
  if (scope === "all") {
    if (!isAdminLevel(session.role) && !(await canAccessModule(session, "hr"))) {
      return NextResponse.json({ error: "Only Admins and Super Admins can view this" }, { status: 403 });
    }
    const pageParam = searchParams.get("page");
    if (pageParam === null) {
      const requests = await listAllLeaveRequests();
      return NextResponse.json({ requests });
    }
    const page = Number(pageParam) || 1;
    const pageSize = Number(searchParams.get("pageSize")) || undefined;
    const { rows, total } = await listAllLeaveRequestsPage(page, pageSize);
    return NextResponse.json({ requests: rows, total });
  }

  const requests = await listLeaveRequestsForUser(session.uid);
  return NextResponse.json({ requests });
}

// Any authenticated user can request leave — for themselves only.
// withSaveKey (0.4.83): a retry from the same form after a lost reply gets the
// first reply back instead of creating a second record (lib/saveKeyServer.ts).
export const POST = withSaveKey("leave-request", async (req: NextRequest) => {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => null);
  const startDate = typeof body?.startDate === "string" ? body.startDate : "";
  const endDate = typeof body?.endDate === "string" ? body.endDate : "";
  const reason = typeof body?.reason === "string" ? body.reason.trim() : "";
  // 0.5.92 (payroll): annual unless said otherwise; unpaid is deducted from pay.
  const leaveType = body?.leaveType === undefined ? "annual" : body.leaveType;
  if (!isLeaveType(leaveType)) return NextResponse.json({ error: "Choose the leave type" }, { status: 400 });

  if (!startDate || !endDate) {
    return NextResponse.json({ error: "Start and end date are required" }, { status: 400 });
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    return NextResponse.json({ error: "Invalid date" }, { status: 400 });
  }
  if (endDate < startDate) {
    return NextResponse.json({ error: "End date must be on or after the start date" }, { status: 400 });
  }

  // Days count Sun-Thu minus public holidays (lib/hrDisplay.ts). A request
  // that covers only weekend/holiday days is pointless, so it's refused.
  const holidayDates = (await listPublicHolidays()).map((h) => h.holiday_date);
  const days = countLeaveDays(startDate, endDate, holidayDates);
  if (days === 0) {
    return NextResponse.json(
      { error: "That range has no working days — weekends (Fri/Sat) and public holidays don't count as leave" },
      { status: 400 }
    );
  }

  // Warn-only (confirmed): a request larger than the remaining balance still
  // goes through, flagged to the approving admin. Compared against the year
  // the request starts in (days falling in that year only).
  const year = Number(startDate.slice(0, 4));
  const balance = await getLeaveBalance(session.uid, year);
  const daysInYear = countLeaveDaysInYear(startDate, endDate, holidayDates, year);
  const exceedsBalance = leaveType === "annual" && balance.remaining !== null && daysInYear > balance.remaining;

  const request = await createLeaveRequest({ userId: session.uid, startDate, endDate, reason, leaveType });

  const recipients = await getAdminLevelRecipientEmails("hr");
  const { subject, html } = leaveRequestSubmittedEmail(request, { days, remaining: balance.remaining, exceedsBalance });
  sendMailInBackground({ to: recipients, subject, html });

  return NextResponse.json({ request, days, exceedsBalance, remaining: balance.remaining }, { status: 201 });
});
