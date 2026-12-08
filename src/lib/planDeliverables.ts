import { query } from "@/lib/db";
import type { PoolClient } from "pg";

// Single source of truth for the client-safe pieces lives in
// planDeliverablesDisplay.ts (no server-only imports) — see its own
// comment. Re-exported here so every existing server-side import site
// (lib/planSteps.ts, the API routes) keeps working unchanged.
export type {
  DeliverableKind,
  DeliverableFileRow,
  DeliverableDefRow,
} from "@/lib/planDeliverablesDisplay";
export { isDeliverableKind, isDeliverableDefFilled, isDeliverableGateSatisfied } from "@/lib/planDeliverablesDisplay";

import { isDeliverableKind, type DeliverableKind } from "@/lib/planDeliverablesDisplay";
import { deleteStoredFile } from "@/lib/privateBlob";

// Since 0.4.74 a deliverable belongs to a calendar item (event) — a
// Strategy step's or a plain Calendar task's alike. The table is still
// called step_deliverable_defs; its step_id column is no longer used.

type Db = Pick<PoolClient, "query">;

// The new deliverable placeholders in a create/edit request body.
export function parseDeliverableDefs(value: unknown): { kind: DeliverableKind; label: string }[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((d) => isDeliverableKind(d?.kind) && typeof d?.label === "string" && d.label.trim())
    .map((d) => ({ kind: d.kind as DeliverableKind, label: (d.label as string).trim() }));
}

// Appends placeholders after the event's existing ones. `db` lets a caller
// add them inside its own transaction (creating a step or a calendar item).
export async function addDeliverableDefs(
  eventId: number,
  defs: { kind: DeliverableKind; label: string }[],
  db: Db = { query: query as Db["query"] }
): Promise<void> {
  if (defs.length === 0) return;
  const start = await db.query<{ n: number }>(
    `SELECT COUNT(*)::int AS n FROM step_deliverable_defs WHERE event_id = $1`,
    [eventId]
  );
  for (let i = 0; i < defs.length; i++) {
    await db.query(`INSERT INTO step_deliverable_defs (event_id, kind, label, sort_order) VALUES ($1, $2, $3, $4)`, [
      eventId,
      defs[i].kind,
      defs[i].label,
      start.rows[0].n + i,
    ]);
  }
}

// Every deliverable upload attaches immediately on select (there's no
// "unsaved, cancel to discard" step for a deliverable file the way
// Procurement's product-picture form has), so the orphaned-upload
// scenario here is different: a def's own uploaded file versions become
// orphaned Blob storage once the def itself is deleted, since Postgres
// only ever cascades the DB rows. Cleaned up best-effort, after the DB
// delete succeeds — a failed blob delete shouldn't roll back the def
// deletion the user actually asked for.
export async function deleteDeliverableDef(id: number): Promise<void> {
  const filesRes = await query<{ blob_url: string }>(
    `SELECT blob_url FROM step_deliverable_files WHERE deliverable_def_id = $1`,
    [id]
  );
  await query(`DELETE FROM step_deliverable_defs WHERE id = $1`, [id]);
  await Promise.all(filesRes.rows.map((f) => deleteStoredFile(f.blob_url)));
}

// Which event a def belongs to and what kind it is (null: no such def).
export async function getDeliverableDef(id: number): Promise<{ event_id: number; kind: DeliverableKind } | null> {
  const res = await query<{ event_id: number; kind: DeliverableKind }>(
    `SELECT event_id, kind FROM step_deliverable_defs WHERE id = $1`,
    [id]
  );
  return res.rows[0] ?? null;
}

// Every uploaded file of these events' deliverables — collected before the
// events are deleted (the rows cascade away), then removed from Blob.
export async function deliverableBlobUrlsForEvents(eventIds: number[], db: Db = { query: query as Db["query"] }): Promise<string[]> {
  if (eventIds.length === 0) return [];
  const res = await db.query<{ blob_url: string }>(
    `SELECT f.blob_url FROM step_deliverable_files f
     JOIN step_deliverable_defs d ON d.id = f.deliverable_def_id
     WHERE d.event_id = ANY($1::int[])`,
    [eventIds]
  );
  return res.rows.map((r) => r.blob_url);
}

// Only meaningful for kind='text' — image/pdf defs are filled via
// addDeliverableFileVersion below instead.
export async function setDeliverableTextValue(id: number, textValue: string, filledBy: number): Promise<void> {
  await query(
    `UPDATE step_deliverable_defs SET text_value = $1, filled_by = $2, filled_at = now() WHERE id = $3`,
    [textValue, filledBy, id]
  );
}

// Re-uploading inserts a new version rather than overwriting — old
// versions stay retrievable (confirmed 2026-09-18). Also stamps the def's
// own filled_by/filled_at, mirroring the text-value path above.
export async function addDeliverableFileVersion(input: {
  deliverableDefId: number;
  blobUrl: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedBy: number;
}): Promise<{ id: number; version_number: number }> {
  const nextVersion = await query<{ next: number }>(
    `SELECT COALESCE(MAX(version_number), 0) + 1 AS next FROM step_deliverable_files WHERE deliverable_def_id = $1`,
    [input.deliverableDefId]
  );
  const versionNumber = nextVersion.rows[0].next;
  const res = await query<{ id: number }>(
    `INSERT INTO step_deliverable_files (deliverable_def_id, version_number, blob_url, file_name, mime_type, size_bytes, uploaded_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [input.deliverableDefId, versionNumber, input.blobUrl, input.fileName, input.mimeType, input.sizeBytes, input.uploadedBy]
  );
  await query(
    `UPDATE step_deliverable_defs SET filled_by = $1, filled_at = now() WHERE id = $2`,
    [input.uploadedBy, input.deliverableDefId]
  );
  return { id: res.rows[0].id, version_number: versionNumber };
}

// The JSON array of one event's deliverable defs (with their file versions,
// newest first), for a SELECT — `eventIdSql` is the outer query's column
// holding the event id (e.g. "s.event_id", "e.id").
//
// Never the storage address (0.5.37): this JSON reaches the browser with
// every step and calendar item (plan pages, the calendar's item view), and a
// Blob address opens for anyone holding it. `blob_url` is always "" here;
// files open through /api/files/deliverable/<id>, which checks permission
// each time (lib/fileAccess.ts). Server code that needs the real addresses
// (deleting the files) reads them from the table directly —
// deliverableBlobUrlsForEvents() above.
export function deliverableDefsJson(eventIdSql: string): string {
  return `COALESCE(
           (SELECT json_agg(json_build_object(
               'id', d.id, 'event_id', d.event_id, 'kind', d.kind, 'label', d.label,
               'sort_order', d.sort_order, 'text_value', d.text_value,
               'filled_by', d.filled_by, 'filled_by_username', fu.username, 'filled_at', d.filled_at,
               'created_at', d.created_at,
               'files', COALESCE(
                 (SELECT json_agg(json_build_object(
                     'id', f.id, 'deliverable_def_id', f.deliverable_def_id, 'version_number', f.version_number,
                     'blob_url', '', 'file_name', f.file_name, 'mime_type', f.mime_type,
                     'size_bytes', f.size_bytes, 'uploaded_by', f.uploaded_by,
                     'uploaded_by_username', uu.username, 'uploaded_at', f.uploaded_at
                   ) ORDER BY f.version_number DESC)
                  FROM step_deliverable_files f LEFT JOIN users uu ON uu.id = f.uploaded_by
                  WHERE f.deliverable_def_id = d.id),
                 '[]'
               )
             ) ORDER BY d.sort_order ASC, d.id ASC)
            FROM step_deliverable_defs d LEFT JOIN users fu ON fu.id = d.filled_by
            WHERE d.event_id = ${eventIdSql}),
           '[]'
         )`;
}
