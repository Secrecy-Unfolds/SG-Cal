import { list, del } from "@vercel/blob";
import { query } from "@/lib/db";

// Generic scheduled orphaned-file cleanup (v4, docs/structural-fixes.md).
// Every upload surface in the app writes to one shared Vercel Blob store;
// this periodically diffs everything actually in that store against every
// URL referenced across the 6 columns that store one, and flags whatever's
// left over. Real employee documents (Civil IDs, passports, contracts) live
// in this store, so nothing here deletes without an explicit safety window
// AND (by default) a dry run — see the cron route for the DRY_RUN gate.

export type BlobSweepResult = {
  dryRun: boolean;
  scanned: number;
  referenced: number;
  candidates: number; // unreferenced AND past the safety window
  candidateUrls: string[]; // only populated in dry-run, for manual review
  deleted: number;
  withinSafetyWindow: number; // unreferenced but too new to touch yet
  failed: number;
  failedUrls: string[];
};

const SAFETY_WINDOW_MS = 7 * 24 * 60 * 60 * 1000; // 7 days, confirmed with the user

export async function getAllReferencedBlobUrls(): Promise<Set<string>> {
  const res = await query<{ url: string }>(`
    SELECT blob_url AS url FROM employee_documents
    UNION
    SELECT blob_url AS url FROM procurement_vendor_documents
    UNION
    SELECT blob_url AS url FROM step_deliverable_files
    UNION
    SELECT picture_url AS url FROM users WHERE picture_url IS NOT NULL
    UNION
    SELECT picture_url AS url FROM procurement_products WHERE picture_url IS NOT NULL
    UNION
    SELECT attachment_url AS url FROM accounting_transactions WHERE attachment_url IS NOT NULL
  `);
  return new Set(res.rows.map((r) => r.url));
}

// dryRun defaults true so nothing can call this live by accident — the cron
// route decides the real value from BLOB_SWEEP_DRY_RUN.
export async function sweepOrphanedBlobs(dryRun = true): Promise<BlobSweepResult> {
  const referenced = await getAllReferencedBlobUrls();
  const cutoff = Date.now() - SAFETY_WINDOW_MS;

  const candidates: string[] = [];
  let scanned = 0;
  let withinSafetyWindow = 0;
  let cursor: string | undefined;

  do {
    const page = await list({ cursor, limit: 1000 });
    scanned += page.blobs.length;
    for (const blob of page.blobs) {
      if (referenced.has(blob.url)) continue;
      if (blob.uploadedAt.getTime() > cutoff) {
        withinSafetyWindow++;
        continue;
      }
      candidates.push(blob.url);
    }
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);

  if (dryRun || candidates.length === 0) {
    return {
      dryRun,
      scanned,
      referenced: referenced.size,
      candidates: candidates.length,
      candidateUrls: dryRun ? candidates : [],
      deleted: 0,
      withinSafetyWindow,
      failed: 0,
      failedUrls: [],
    };
  }

  let deleted = 0;
  let failed = 0;
  const failedUrls: string[] = [];
  try {
    await del(candidates); // del() accepts string[] — one batched call
    deleted = candidates.length;
  } catch {
    // Batch call failed outright — fall back to per-URL best-effort so one
    // bad entry doesn't sink the whole sweep (matches this codebase's
    // existing del(...).catch(() => {}) convention elsewhere).
    const results = await Promise.allSettled(candidates.map((url) => del(url)));
    results.forEach((r, i) => {
      if (r.status === "fulfilled") deleted++;
      else {
        failed++;
        failedUrls.push(candidates[i]);
      }
    });
  }

  return {
    dryRun,
    scanned,
    referenced: referenced.size,
    candidates: candidates.length,
    candidateUrls: [],
    deleted,
    withinSafetyWindow,
    failed,
    failedUrls,
  };
}
