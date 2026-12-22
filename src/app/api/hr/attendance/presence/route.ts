import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import {
  autoCheckOutOpenDays,
  getAttendanceForDate,
  getUsualFacilityId,
  isOnApprovedLeave,
  recordAttendancePresence,
} from "@/lib/hr";
import { listFacilities } from "@/lib/facilities";
import { getMuscatNowParts } from "@/lib/time";

export const runtime = "nodejs";

// 0.5.111 (docs/erp-v6-roadmap.md, "The user's list of 2026-12-15"). Every
// open app page calls this on load and every few minutes while on screen
// (components/CheckInBar.tsx), for the signed-in person only:
// 1. closes their own earlier days left without a check-out (the reminder
//    sweep does it for everyone too);
// 2. notes the ERP is open, on today's record while it's checked in and
//    not out: the time an automatic check-out uses;
// 3. says whether to offer the check-in bar: no record today and no
//    approved leave today. With `withFacilities`, the bar's facility list
//    and the person's usual facility come back too.
// A POST: it writes.
export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => null);
  const withFacilities = body?.withFacilities === true;

  const { dateKey } = getMuscatNowParts();
  await autoCheckOutOpenDays(dateKey, session.uid);
  await recordAttendancePresence(session.uid, dateKey);

  const record = await getAttendanceForDate(session.uid, dateKey);
  const onLeave = record ? false : await isOnApprovedLeave(session.uid, dateKey);
  const offerCheckIn = !record && !onLeave;

  let facilities: { id: number; name: string }[] = [];
  let usualFacilityId: number | null = null;
  if (offerCheckIn && withFacilities) {
    const [all, usual] = await Promise.all([listFacilities(), getUsualFacilityId(session.uid)]);
    facilities = all.map((f) => ({ id: f.id, name: f.name }));
    usualFacilityId = usual !== null && facilities.some((f) => f.id === usual) ? usual : null;
  }

  return NextResponse.json({
    today: dateKey,
    checkedIn: !!record,
    checkedOut: !!record?.check_out_at,
    onLeave,
    offerCheckIn,
    facilities,
    usualFacilityId,
  });
}
