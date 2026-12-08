import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isFileKind } from "@/lib/storedFiles";
import { serveStoredFile } from "@/lib/fileAccess";

export const runtime = "nodejs";

// GET /api/files/<kind>/<id>: one uploaded file, after checking this person
// may see the record it belongs to (lib/fileAccess.ts, 0.5.31). The only way
// the app links to an employee document, vendor document, transaction
// receipt or plan deliverable.
export async function GET(_req: NextRequest, { params }: { params: { kind: string; id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const id = Number(params.id);
  if (!isFileKind(params.kind) || !Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ error: "File not found" }, { status: 404 });
  }
  return serveStoredFile(params.kind, id, session);
}
