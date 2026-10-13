import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { checkIn } from "@/lib/hr";
import { getMuscatNowParts } from "@/lib/time";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => null);
  const facilityId = Number.isFinite(body?.facilityId) ? Number(body.facilityId) : null;

  const { dateKey } = getMuscatNowParts();
  const record = await checkIn(session.uid, dateKey, facilityId);
  return NextResponse.json({ record });
}
