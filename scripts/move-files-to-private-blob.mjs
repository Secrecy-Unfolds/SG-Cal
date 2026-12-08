// Moves the sensitive uploads from the public Blob store to the private one
// (0.5.33, lib/privateBlob.ts). Prepared 2026-11-24; RUN ONLY ON THE
// USER'S GO-AHEAD, once the private store is connected (it touches the
// live database and file stores).
//
//   node scripts/move-files-to-private-blob.mjs            dry run: counts only, changes nothing
//   node scripts/move-files-to-private-blob.mjs --apply    moves the files
//
// Needs DATABASE_URL, BLOB_READ_WRITE_TOKEN (the public store) and
// PRIVATE_BLOB_READ_WRITE_TOKEN (the private store) in the environment, e.g.
// `node --env-file=.env scripts/move-files-to-private-blob.mjs`.
//
// For each file still in the public store: copy it into the private store
// under the same path, point the database row at the copy (only if the row
// still has the old address), then delete the public copy. A crash at any
// point leaves every row pointing at a file that exists, and running again
// carries on with what's left. Profile photos and product pictures stay
// public.

import pg from "pg";
import { put, del } from "@vercel/blob";

const TABLES = [
  { table: "employee_documents", column: "blob_url", what: "employee documents" },
  { table: "procurement_vendor_documents", column: "blob_url", what: "vendor documents" },
  { table: "accounting_transactions", column: "attachment_url", what: "transaction receipts" },
  { table: "step_deliverable_files", column: "blob_url", what: "plan deliverables" },
];
const PUBLIC_HOST = /^[a-z0-9-]+\.public\.blob\.vercel-storage\.com$/i;

const apply = process.argv.includes("--apply");
const { DATABASE_URL, BLOB_READ_WRITE_TOKEN, PRIVATE_BLOB_READ_WRITE_TOKEN } = process.env;
if (!DATABASE_URL) throw new Error("DATABASE_URL is not set");
if (apply && (!BLOB_READ_WRITE_TOKEN || !PRIVATE_BLOB_READ_WRITE_TOKEN)) {
  throw new Error("--apply needs both BLOB_READ_WRITE_TOKEN and PRIVATE_BLOB_READ_WRITE_TOKEN");
}

const isPublic = (url) => {
  try {
    return PUBLIC_HOST.test(new URL(url).hostname);
  } catch {
    return false;
  }
};

const db = new pg.Client({ connectionString: DATABASE_URL });
await db.connect();
console.log(`Database: ${new URL(DATABASE_URL).hostname.split(".")[0]} · ${apply ? "APPLY: moving files" : "dry run: nothing is changed"}`);

let moved = 0;
let failed = 0;
for (const { table, column, what } of TABLES) {
  const res = await db.query(`SELECT id, ${column} AS url FROM ${table} WHERE ${column} IS NOT NULL`);
  const pending = res.rows.filter((r) => isPublic(r.url));
  console.log(`${what}: ${res.rows.length} with a file, ${pending.length} still public`);
  if (!apply) continue;

  for (const row of pending) {
    try {
      const download = await fetch(row.url, { redirect: "error" });
      if (!download.ok) throw new Error(`download ${download.status}`);
      const body = Buffer.from(await download.arrayBuffer());
      const pathname = decodeURIComponent(new URL(row.url).pathname.slice(1));
      const copy = await put(pathname, body, {
        access: "private",
        token: PRIVATE_BLOB_READ_WRITE_TOKEN,
        addRandomSuffix: false,
        allowOverwrite: true,
        contentType: download.headers.get("content-type") ?? undefined,
      });
      const updated = await db.query(`UPDATE ${table} SET ${column} = $1 WHERE id = $2 AND ${column} = $3`, [copy.url, row.id, row.url]);
      if (updated.rowCount === 1) {
        await del(row.url, { token: BLOB_READ_WRITE_TOKEN });
        moved += 1;
      } else {
        // The row changed meanwhile: leave the public file, drop the copy.
        await del(copy.url, { token: PRIVATE_BLOB_READ_WRITE_TOKEN });
      }
    } catch (err) {
      failed += 1;
      console.error(`  ${table} #${row.id}: not moved (${err.message})`);
    }
  }
}
await db.end();
if (apply) console.log(`Moved ${moved} file(s); ${failed} failed (run again to retry them).`);
