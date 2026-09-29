import { NextRequest, NextResponse } from "next/server";
import { isAuthorizedCronRequest } from "@/lib/cronAuth";
import { sweepOrphanedBlobs } from "@/lib/blobCleanup";

export const runtime = "nodejs";

// Runs once daily (vercel.json) — a 7-day safety window gives huge margin,
// so this doesn't need reminder-sweep's 10-15 min external-scheduler cadence.
// BLOB_SWEEP_DRY_RUN unset or "true" => log-only, never deletes. Must be
// explicitly set to "false" (in Vercel's project env vars) to actually
// delete anything — confirm a few days of dry-run logs look right first.
export async function GET(req: NextRequest) {
  if (!isAuthorizedCronRequest(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const dryRun = process.env.BLOB_SWEEP_DRY_RUN !== "false";
  const result = await sweepOrphanedBlobs(dryRun);

  if (result.failedUrls.length > 0) {
    console.error("Orphaned blob sweep: failed to delete", result.failedUrls);
  }
  if (dryRun && result.candidateUrls.length > 0) {
    console.log("Orphaned blob sweep (dry run) candidates:", result.candidateUrls);
  }

  return NextResponse.json({ ok: true, ...result });
}
