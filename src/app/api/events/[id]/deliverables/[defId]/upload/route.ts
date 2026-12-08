import { NextRequest, NextResponse } from "next/server";
import { putSensitiveFile } from "@/lib/privateBlob";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { getEventById } from "@/lib/events";
import { addDeliverableFileVersion, getDeliverableDef } from "@/lib/planDeliverables";
import { canFillWork, fillWorkDeniedMessage } from "@/lib/itemStatus";
import { goneMessage } from "@/lib/notFound";
import { fileHref } from "@/lib/storedFiles";

export const runtime = "nodejs";

const MAX_SIZE_BYTES = 4 * 1024 * 1024; // 4MB — same cap as procurement/accounting uploads

function parseId(idParam: string): number | null {
  const id = Number(idParam);
  return Number.isInteger(id) && id > 0 ? id : null;
}

// Uploads a new version of an image/PDF deliverable (0.4.74 — any calendar
// item's; was under /api/plans/steps/[id]/deliverables, Admin-only).
// Re-uploading adds a version rather than overwriting (see db/schema.sql's
// comment on step_deliverable_files). Who: canFillWork.
export async function POST(req: NextRequest, { params }: { params: { id: string; defId: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const eventId = parseId(params.id);
  const defId = parseId(params.defId);
  if (!eventId || !defId) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  const [event, def] = await Promise.all([getEventById(eventId), getDeliverableDef(defId)]);
  if (!event || !def || def.event_id !== eventId) {
    return NextResponse.json({ error: goneMessage("deliverable") }, { status: 404 });
  }
  if (!canFillWork({ uid: session.uid, isAdmin: isAdminLevel(session.role) }, event)) {
    return NextResponse.json({ error: fillWorkDeniedMessage(event.type) }, { status: 403 });
  }
  if (def.kind !== "image" && def.kind !== "pdf") {
    return NextResponse.json({ error: "This deliverable doesn't accept a file upload" }, { status: 400 });
  }

  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return NextResponse.json(
      { error: "Uploads aren't configured yet (missing BLOB_READ_WRITE_TOKEN) — see SETUP.md" },
      { status: 500 }
    );
  }

  const formData = await req.formData().catch(() => null);
  const file = formData?.get("file");
  if (!file || !(file instanceof File)) {
    return NextResponse.json({ error: "No file uploaded" }, { status: 400 });
  }
  const isImage = file.type.startsWith("image/");
  const isPdf = file.type === "application/pdf";
  if (def.kind === "image" && !isImage) {
    return NextResponse.json({ error: "This deliverable only accepts image files" }, { status: 400 });
  }
  if (def.kind === "pdf" && !isPdf) {
    return NextResponse.json({ error: "This deliverable only accepts PDF files" }, { status: 400 });
  }
  if (file.size > MAX_SIZE_BYTES) {
    return NextResponse.json({ error: "File must be 4MB or smaller" }, { status: 400 });
  }

  const safeName = file.name.replace(/[^a-zA-Z0-9.\-_]/g, "_");
  // Private store when connected, else public as before (lib/privateBlob.ts, 0.5.33).
  const storedUrl = await putSensitiveFile(`plans/deliverables/${defId}-${Date.now()}-${safeName}`, file, file.type || undefined);

  const version = await addDeliverableFileVersion({
    deliverableDefId: defId,
    blobUrl: storedUrl,
    fileName: file.name,
    mimeType: file.type,
    sizeBytes: file.size,
    uploadedBy: session.uid,
  });

  // The app's checked link, never the storage address (0.5.37) — the same
  // rule as the deliverable lists (lib/planDeliverables.ts's deliverableDefsJson).
  return NextResponse.json(
    { id: version.id, versionNumber: version.version_number, url: fileHref("deliverable", version.id) },
    { status: 201 }
  );
}
