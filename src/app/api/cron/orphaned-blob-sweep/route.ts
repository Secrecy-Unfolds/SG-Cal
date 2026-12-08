import { NextRequest, NextResponse } from "next/server";
import { isAuthorizedCronRequest } from "@/lib/cronAuth";
import { sweepOrphanedBlobs } from "@/lib/blobCleanup";
import { markRun, runStep, stepFailed } from "@/lib/jobSteps";

export const runtime = "nodejs";

// Runs once daily (vercel.json) — a 7-day safety window gives huge margin,
// so this doesn't need reminder-sweep's 10-15 min external-scheduler cadence.
// BLOB_SWEEP_DRY_RUN unset or "true" => log-only, never deletes. Must be
// explicitly set to "false" (in Vercel's project env vars) to actually
// delete anything — confirm a few days of dry-run logs look right first.
// 0.5.36: also sweeps the private store when PRIVATE_BLOB_READ_WRITE_TOKEN is
// set (lib/blobCleanup.ts). The top-level counts stay (now totals across both
// stores) and the response adds `public` / `private` (null = not connected);
// the candidate and failed URL lists below cover both stores.
export async function GET(req: NextRequest) {
  if (!isAuthorizedCronRequest(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // 0.5.99: recorded and watched (lib/jobSteps.ts).
  await markRun("blobs");
  const dryRun = process.env.BLOB_SWEEP_DRY_RUN !== "false";
  const result = await runStep("blobs.sweep", () => sweepOrphanedBlobs(dryRun), null);
  if (!result) return NextResponse.json({ ok: false, error: "The sweep failed; see Settings → Scheduled jobs" }, { status: 500 });

  if (result.failedUrls.length > 0) {
    console.error("Orphaned blob sweep: failed to delete", result.failedUrls);
    await stepFailed("blobs.sweep", `${result.failedUrls.length} unused file${result.failedUrls.length === 1 ? "" : "s"} couldn't be deleted`);
  }
  if (dryRun && result.candidateUrls.length > 0) {
    console.log("Orphaned blob sweep (dry run) candidates:", result.candidateUrls);
  }

  return NextResponse.json({ ok: true, ...result });
}
