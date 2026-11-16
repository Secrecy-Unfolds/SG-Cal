import { NextRequest, NextResponse } from "next/server";
import { getEmailsByIds } from "@/lib/users";
import { sendMailInBackground } from "@/lib/mailer";
import { attendanceChangedEmail } from "@/lib/hrEmailTemplates";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { canAccessModule } from "@/lib/orgModules";
import { adminCreateAttendance, listAllAttendance, listAllAttendancePage, listAttendanceForUser } from "@/lib/hr";
import { withSaveKey } from "@/lib/saveKeyServer";

export const runtime = "nodejs";

// Own records by default; ?scope=all (Admin-level, or HR-module viewer)
// returns everyone's. Within scope=all: no `page` param returns the full
// list (unchanged); with `page`/`pageSize` it's the /hr Attendance tab's
// server-paginated table.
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
      const records = await listAllAttendance();
      return NextResponse.json({ records });
    }
    const page = Number(pageParam) || 1;
    const pageSize = Number(searchParams.get("pageSize")) || undefined;
    const { rows, total } = await listAllAttendancePage(page, pageSize);
    return NextResponse.json({ records: rows, total });
  }

  const records = await listAttendanceForUser(session.uid);
  return NextResponse.json({ records });
}

// Admin-level only: add a day's record for an employee after the fact
// (e.g. they forgot to check in). `checkInAt`/`checkOutAt` are ISO instants.
// withSaveKey (0.4.83): a retry from the same form after a lost reply gets the
// first reply back instead of creating a second record (lib/saveKeyServer.ts).
export const POST = withSaveKey("attendance-record", async (req: NextRequest) => {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role)) {
    return NextResponse.json({ error: "Only Admins and Super Admins can edit attendance" }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const userId = typeof body?.userId === "number" ? body.userId : null;
  const workDate = typeof body?.workDate === "string" ? body.workDate : "";
  const checkInAt = typeof body?.checkInAt === "string" ? new Date(body.checkInAt) : null;
  const checkOutAt = typeof body?.checkOutAt === "string" && body.checkOutAt ? new Date(body.checkOutAt) : null;

  if (!userId || !/^\d{4}-\d{2}-\d{2}$/.test(workDate) || !checkInAt || isNaN(checkInAt.getTime())) {
    return NextResponse.json({ error: "Employee, date and check-in time are required" }, { status: 400 });
  }
  if (checkOutAt && isNaN(checkOutAt.getTime())) {
    return NextResponse.json({ error: "Invalid check-out time" }, { status: 400 });
  }

  const result = await adminCreateAttendance({ userId, workDate, checkInAt, checkOutAt, editedBy: session.uid });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });

  if (result.record.user_id !== session.uid) {
    const recipients = await getEmailsByIds([result.record.user_id]);
    const { subject, html } = attendanceChangedEmail("added", result.record, session.username);
    sendMailInBackground({ to: recipients, subject, html });
  }
  return NextResponse.json({ record: result.record }, { status: 201 });
});
