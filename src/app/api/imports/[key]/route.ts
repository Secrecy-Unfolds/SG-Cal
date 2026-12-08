import { todayMuscat } from "@/lib/time";
import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { importByKey } from "@/lib/imports/registry";
import { runImport } from "@/lib/imports/engine";
import { toCsv } from "@/lib/reports/csv";
import { IMPORT_MAX_BYTES } from "@/lib/imports/types";
import type { ReportColumn, ReportColumnType } from "@/lib/reports/types";
import type { ImportColumnType } from "@/lib/imports/types";

export const runtime = "nodejs";
// A big file is up to 1000 rows through the forms' own save functions.
export const maxDuration = 300;

// One route for every import on the Import page (lib/imports/registry.ts).
// Access is each import's own canRun: the same rule as the form that adds
// that record (scoped 2026-11-22).

// GET /api/imports/<key>?file=template|current
//   template  the header row only, to fill in
//   current   today's records in the same columns, to edit and re-import
//             with "Update existing records" on
export async function GET(req: NextRequest, { params }: { params: { key: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const def = importByKey(params.key);
  if (!def) return NextResponse.json({ error: "No such import" }, { status: 404 });
  if (!(await def.canRun(session))) {
    return NextResponse.json({ error: "You can't import these records" }, { status: 403 });
  }

  const kind = req.nextUrl.searchParams.get("file");
  if (kind !== "template" && kind !== "current") {
    return NextResponse.json({ error: "file must be template or current" }, { status: 400 });
  }
  if (kind === "current" && !def.exportRows) {
    return NextResponse.json({ error: "This import has no export" }, { status: 404 });
  }

  // Written with the Reports CSV writer (UTF-8 BOM, raw numbers, ISO dates),
  // so what goes out reads straight back in.
  const csvType = (t: ImportColumnType): ReportColumnType =>
    t === "integer" ? "integer" : t === "number" ? "number" : t === "date" ? "date" : "text";
  const columns: ReportColumn[] = def.catalog.columns.map((c) => ({ key: c.key, header: c.header, type: csvType(c.type) }));
  const rows = kind === "current" ? await def.exportRows!(session) : [];
  const csv = toCsv({ kind: "table", columns, rows });
  const today = todayMuscat();
  const filename = kind === "template" ? `${def.catalog.key}-import-template.csv` : `${def.catalog.key}-${today}.csv`;
  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}

// POST /api/imports/<key>  (multipart: file, update=1|0, commit=1|0)
// commit=0 is the preview: the whole import run and rolled back.
// commit=1 saves it, only if every row is valid; otherwise nothing is saved
// and the problems come back the same as a preview.
export async function POST(req: NextRequest, { params }: { params: { key: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const def = importByKey(params.key);
  if (!def) return NextResponse.json({ error: "No such import" }, { status: 404 });
  if (!(await def.canRun(session))) {
    return NextResponse.json({ error: "You can't import these records" }, { status: 403 });
  }

  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!form || !(file instanceof Blob)) return NextResponse.json({ error: "Choose a CSV file to upload" }, { status: 400 });
  if (file.size > IMPORT_MAX_BYTES) {
    return NextResponse.json({ error: "The file is over 4 MB. Split it into smaller files." }, { status: 400 });
  }
  const fileName = file instanceof File ? file.name : "upload.csv";
  const bytes = new Uint8Array(await file.arrayBuffer());

  const outcome = await runImport(def, { bytes, fileName }, session, {
    update: form.get("update") === "1",
    commit: form.get("commit") === "1",
  });
  return NextResponse.json({ outcome }, { headers: { "Cache-Control": "no-store" } });
}
