import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { isAdminLevel } from "@/lib/users";
import { canAccessModule } from "@/lib/orgModules";
import { getEmployeeDetailsForViewer } from "@/lib/hr";
import { getTransactionById } from "@/lib/accounting";
import { getEventById, isEventVisibleToViewer } from "@/lib/events";
import { subordinateIdsFor } from "@/lib/itemStatusServer";
import { canViewScopedRecord } from "@/lib/recordAccess";
import { servesInline, type FileKind } from "@/lib/storedFiles";
import { fetchStoredFile, isOwnBlobUrl } from "@/lib/blobRead";
import { recordDataAccess } from "@/lib/dataAccessLog";
import type { SessionPayload } from "@/lib/session";

// Server side of /api/files/<kind>/<id> (lib/storedFiles.ts, 0.5.31): find
// the file, check this person may see the record it belongs to (the same
// rule as the page that lists it), and stream it. Each kind's rule:
//   employee-document    who may view that employee's record
//                        (getEmployeeDetailsForViewer: self, Admin-level, or
//                        above them in the reporting chain)
//   vendor-document      the Procurement module (Admin-level, or a
//                        "procurement" Department viewer), as the vendor list
//   transaction-receipt  the Accounting module, and the transaction's own
//                        team or project (recordAccess.ts), as the ledger;
//                        a payroll entry's receipt is Admin-level only, since
//                        the ledger hides payroll detail from everyone else
//   deliverable          whoever the calendar shows that item to
//                        (isEventVisibleToViewer), as the item view

type StoredFile = { url: string; fileName: string; mimeType: string };
type Lookup = { file: StoredFile; allowed: boolean } | null;

async function employeeDocument(id: number, session: SessionPayload): Promise<Lookup> {
  const res = await query<{ user_id: number; blob_url: string; file_name: string; mime_type: string }>(
    `SELECT user_id, blob_url, file_name, mime_type FROM employee_documents WHERE id = $1`,
    [id]
  );
  const row = res.rows[0];
  if (!row) return null;
  const view = await getEmployeeDetailsForViewer(row.user_id, session.uid, session.role);
  return { file: { url: row.blob_url, fileName: row.file_name, mimeType: row.mime_type }, allowed: view.ok };
}

async function vendorDocument(id: number, session: SessionPayload): Promise<Lookup> {
  const res = await query<{ blob_url: string; file_name: string; mime_type: string }>(
    `SELECT blob_url, file_name, mime_type FROM procurement_vendor_documents WHERE id = $1`,
    [id]
  );
  const row = res.rows[0];
  if (!row) return null;
  const allowed = isAdminLevel(session.role) || (await canAccessModule(session, "procurement"));
  return { file: { url: row.blob_url, fileName: row.file_name, mimeType: row.mime_type }, allowed };
}

async function transactionReceipt(id: number, session: SessionPayload): Promise<Lookup> {
  const t = await getTransactionById(id);
  if (!t?.attachment_url) return null;
  const admin = isAdminLevel(session.role);
  const allowed =
    admin ||
    (t.payroll_run_id === null && (await canAccessModule(session, "accounting")) && (await canViewScopedRecord(session, t)));
  const fileName = decodeURIComponent(new URL(t.attachment_url).pathname.split("/").pop() ?? `receipt-${id}`);
  return { file: { url: t.attachment_url, fileName, mimeType: "" }, allowed };
}

async function deliverable(id: number, session: SessionPayload): Promise<Lookup> {
  const res = await query<{ event_id: number; blob_url: string; file_name: string; mime_type: string }>(
    `SELECT d.event_id, f.blob_url, f.file_name, f.mime_type
       FROM step_deliverable_files f JOIN step_deliverable_defs d ON d.id = f.deliverable_def_id
      WHERE f.id = $1`,
    [id]
  );
  const row = res.rows[0];
  if (!row) return null;
  const event = await getEventById(row.event_id);
  if (!event) return null;
  const allowed =
    isAdminLevel(session.role) || isEventVisibleToViewer(event, session.uid, await subordinateIdsFor(session.uid, session.role));
  return { file: { url: row.blob_url, fileName: row.file_name, mimeType: row.mime_type }, allowed };
}

const LOOKUPS: Record<FileKind, (id: number, session: SessionPayload) => Promise<Lookup>> = {
  "employee-document": employeeDocument,
  "vendor-document": vendorDocument,
  "transaction-receipt": transactionReceipt,
  deliverable,
};

function contentDisposition(inline: boolean, fileName: string): string {
  const ascii = fileName.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `${inline ? "inline" : "attachment"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

export async function serveStoredFile(kind: FileKind, id: number, session: SessionPayload): Promise<NextResponse> {
  const found = await LOOKUPS[kind](id, session);
  // A refused attempt on a file that exists is recorded (0.5.36): someone
  // trying links they can't open shows on the Data access page.
  if (found && !found.allowed) {
    await recordDataAccess(session, { kind: "file", subject: kind, recordId: id, allowed: false, details: { fileName: found.file.fileName } });
  }
  // Not found and not allowed look the same, so a link can't be used to
  // learn whether a file exists.
  if (!found || !found.allowed) return NextResponse.json({ error: "File not found" }, { status: 404 });

  // Only the app's own Blob store is ever fetched (lib/blobRead.ts).
  if (!isOwnBlobUrl(found.file.url)) return NextResponse.json({ error: "File not found" }, { status: 404 });
  const upstream = await fetchStoredFile(found.file.url);
  if (!upstream?.body) return NextResponse.json({ error: "The file couldn't be loaded" }, { status: 502 });
  // Who opened which file, and when (lib/dataAccessLog.ts, 0.5.36).
  await recordDataAccess(session, { kind: "file", subject: kind, recordId: id, details: { fileName: found.file.fileName } });

  const mimeType = found.file.mimeType || upstream.headers.get("content-type")?.split(";")[0] || "";
  const inline = servesInline(mimeType);
  const headers: Record<string, string> = {
    "Content-Type": inline ? mimeType : "application/octet-stream",
    "Content-Disposition": contentDisposition(inline, found.file.fileName),
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  };
  const length = upstream.headers.get("content-length");
  if (length) headers["Content-Length"] = length;
  return new NextResponse(upstream.body, { status: 200, headers });
}
