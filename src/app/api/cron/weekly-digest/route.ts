import { NextRequest, NextResponse } from "next/server";
import { maybeSendWeeklyDigest } from "@/lib/digests";
import { isAuthorizedCronRequest } from "@/lib/cronAuth";
import { markRun, runStep } from "@/lib/jobSteps";

export const runtime = "nodejs";

// Kept as a fallback for vercel.json's fixed daily trigger — the actual
// Super-Admin-configured send time is what /api/cron/reminder-sweep checks
// on every frequent external ping (see src/lib/digests.ts).
export async function GET(req: NextRequest) {
  if (!isAuthorizedCronRequest(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // 0.5.99: recorded and watched (lib/jobSteps.ts).
  await markRun("morning");
  const result = await runStep("morning.weekly_digest", maybeSendWeeklyDigest, null);
  return NextResponse.json({ ok: true, ...result });
}
