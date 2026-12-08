import { NextRequest, NextResponse } from "next/server";
import { maybeSendDailyDigest } from "@/lib/digests";
import { isAuthorizedCronRequest } from "@/lib/cronAuth";
import { deleteOldDataAccess } from "@/lib/dataAccessLog";
import { deleteStaleLoginAttempts } from "@/lib/loginRateLimit";
import { processGlOutbox } from "@/lib/gl/postings";
import { runDueDepreciation } from "@/lib/fixedAssets";
import { checkJobsRunning, markRun, runStep } from "@/lib/jobSteps";

export const runtime = "nodejs";

// Kept as a fallback for vercel.json's fixed daily trigger — the actual
// Super-Admin-configured send time is what /api/cron/reminder-sweep checks
// on every frequent external ping (see src/lib/digests.ts).
//
// Since 0.5.36 it also removes Data access log rows older than 2 years
// (lib/dataAccessLog.ts): this is the one job that runs exactly once a day.
export async function GET(req: NextRequest) {
  if (!isAuthorizedCronRequest(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // 0.5.99: each step runs on its own (lib/jobSteps.ts): a failure is
  // recorded and emailed to the Super Admin, and the next steps still run.
  await markRun("nightly");
  const result = await runStep("nightly.digest", maybeSendDailyDigest, null);
  const dataAccessRowsRemoved = await runStep("nightly.data_access_cleanup", deleteOldDataAccess, 0);
  // And (0.5.37) failed-sign-in counts whose window ended a day ago
  // (lib/loginRateLimit.ts).
  const loginAttemptRowsRemoved = await runStep("nightly.login_cleanup", deleteStaleLoginAttempts, 0);
  // The daily backstop for the General Ledger's automatic postings (0.5.45;
  // the reminder sweep also runs this every few minutes when its external
  // scheduler is set up).
  const glPostings = await runStep("nightly.gl", () => processGlOutbox({ limit: 500 }), { synced: 0, waiting: 0 });
  // 0.5.86 (A7 part 3): each month-end's depreciation, posted the night
  // after it (this runs at midnight Muscat time), once depreciation is
  // started. Missed months are caught up in order.
  const depreciation = await runStep("nightly.depreciation", () => runDueDepreciation({ id: null, username: "system" }), []);
  // The reminder sweep ran in the last 2 hours (0.5.99): its external
  // scheduler is the one thing Vercel doesn't run. Never having run counts.
  const stopped = await checkJobsRunning([{ job: "sweep", neverCounts: true }]);
  return NextResponse.json({ ok: true, ...result, dataAccessRowsRemoved, loginAttemptRowsRemoved, glPostings, depreciation, stopped });
}
