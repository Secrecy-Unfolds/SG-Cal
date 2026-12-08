import { NextRequest, NextResponse } from "next/server";
import { glReader } from "@/lib/gl/routeAccess";
import { previewOf, readStatementForm } from "../_read";

export const runtime = "nodejs";

// A bank statement file read with a mapping (the form's, else the account's
// saved one, else a guess from its headers), without saving anything (0.5.77,
// A5 part 1). Admin-level.
export async function POST(req: NextRequest) {
  const access = await glReader();
  if ("denied" in access) return access.denied;
  const read = await readStatementForm(await req.formData().catch(() => null));
  if ("error" in read) return NextResponse.json({ error: read.error }, { status: read.status });
  const { mapped, fresh, duplicates, summary } = await previewOf(read);
  return NextResponse.json({
    currency: read.currency,
    mapping: read.mapping,
    mappingSource: read.mappingSource,
    headers: mapped.headers,
    firstRows: read.rows.slice(0, 12),
    lines: mapped.lines.length,
    newLines: fresh.length,
    duplicates: duplicates.length,
    sample: fresh.slice(0, 15),
    problems: mapped.problems.slice(0, 30),
    problemCount: mapped.problems.length,
    summary,
  });
}
