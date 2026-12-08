import { list, del } from "@vercel/blob";
import { query } from "@/lib/db";
import { isPrivateBlobUrl, privateBlobToken, publicBlobToken } from "@/lib/privateBlob";

// Generic scheduled orphaned-file cleanup (v4, docs/structural-fixes.md).
// Every upload surface in the app writes to one shared Vercel Blob store;
// this periodically diffs everything actually in that store against every
// URL referenced across the 6 columns that store one, and flags whatever's
// left over. Real employee documents (Civil IDs, passports, contracts) live
// in this store, so nothing here deletes without an explicit safety window
// AND (by default) a dry run — see the cron route for the DRY_RUN gate.
//
// 0.5.36: once the PRIVATE store is connected (PRIVATE_BLOB_READ_WRITE_TOKEN,
// lib/privateBlob.ts), the four sensitive kinds live there instead, so the
// private store is swept too — same referenced-URL set, same safety window,
// same dry-run gate, listed and deleted with the private token. Without
// that env var only the public store is swept, exactly as before.

// One store's counts.
export type BlobStoreSweepResult = {
  scanned: number;
  candidates: number; // unreferenced AND past the safety window
  candidateUrls: string[]; // only populated in dry-run, for manual review
  deleted: number;
  withinSafetyWindow: number; // unreferenced but too new to touch yet
  failed: number;
  failedUrls: string[];
};

// The top-level counts are the totals across both stores (just the public
// store's when the private one isn't connected — the same fields and values
// as before 0.5.36); `public` / `private` break them down per store.
export type BlobSweepResult = BlobStoreSweepResult & {
  dryRun: boolean;
  referenced: number;
  public: BlobStoreSweepResult;
  private: BlobStoreSweepResult | null; // null = private store not connected
};

const SAFETY_WINDOW_MS = 7 * 24 * 60 * 60 * 1000; // 7 days, confirmed with the user

// Covers both stores: after the move to the private store (0.5.33,
// scripts/move-files-to-private-blob.mjs) the employee_documents,
// procurement_vendor_documents, step_deliverable_files and
// accounting_transactions rows hold private-store URLs, so the private sweep
// compares against this same set.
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

// Sweeps one store: the public one (its BLOB_READ_WRITE_TOKEN, passed
// explicitly since 0.5.44 when it's set) or the private one (its token).
async function sweepStore(
  referenced: Set<string>,
  cutoff: number,
  dryRun: boolean,
  store: { kind: "public" | "private"; token: string | null }
): Promise<BlobStoreSweepResult> {
  const token = store.token ?? undefined;
  const auth = token ? { token } : {};
  const candidates: string[] = [];
  let scanned = 0;
  let withinSafetyWindow = 0;
  let cursor: string | undefined;

  do {
    const page = await list({ ...auth, cursor, limit: 1000 });
    scanned += page.blobs.length;
    for (const blob of page.blobs) {
      if (referenced.has(blob.url)) continue;
      // Private sweep: only ever delete an address that really is on the
      // private store, so a misconfigured token can't turn this into a
      // second pass over the public one.
      if (store.kind === "private" && !isPrivateBlobUrl(blob.url)) continue;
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
      scanned,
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
    await (token ? del(candidates, auth) : del(candidates)); // del() accepts string[] — one batched call
    deleted = candidates.length;
  } catch {
    // Batch call failed outright — fall back to per-URL best-effort so one
    // bad entry doesn't sink the whole sweep (matches this codebase's
    // existing del(...).catch(() => {}) convention elsewhere).
    const results = await Promise.allSettled(candidates.map((url) => (token ? del(url, auth) : del(url))));
    results.forEach((r, i) => {
      if (r.status === "fulfilled") deleted++;
      else {
        failed++;
        failedUrls.push(candidates[i]);
      }
    });
  }

  return {
    scanned,
    candidates: candidates.length,
    candidateUrls: [],
    deleted,
    withinSafetyWindow,
    failed,
    failedUrls,
  };
}

// dryRun defaults true so nothing can call this live by accident — the cron
// route decides the real value from BLOB_SWEEP_DRY_RUN.
export async function sweepOrphanedBlobs(dryRun = true): Promise<BlobSweepResult> {
  const referenced = await getAllReferencedBlobUrls();
  const cutoff = Date.now() - SAFETY_WINDOW_MS;

  const publicResult = await sweepStore(referenced, cutoff, dryRun, { kind: "public", token: publicBlobToken() });
  const token = privateBlobToken();
  const privateResult = token ? await sweepStore(referenced, cutoff, dryRun, { kind: "private", token }) : null;

  const stores = privateResult ? [publicResult, privateResult] : [publicResult];
  const sum = (pick: (r: BlobStoreSweepResult) => number) => stores.reduce((n, r) => n + pick(r), 0);

  return {
    dryRun,
    scanned: sum((r) => r.scanned),
    referenced: referenced.size,
    candidates: sum((r) => r.candidates),
    candidateUrls: stores.flatMap((r) => r.candidateUrls),
    deleted: sum((r) => r.deleted),
    withinSafetyWindow: sum((r) => r.withinSafetyWindow),
    failed: sum((r) => r.failed),
    failedUrls: stores.flatMap((r) => r.failedUrls),
    public: publicResult,
    private: privateResult,
  };
}
