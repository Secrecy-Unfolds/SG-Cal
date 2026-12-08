import { NextResponse } from "next/server";
import { glErrorResponse, glReader, glWriter } from "@/lib/gl/routeAccess";
import { listCategoryMappings, saveCategoryMappings } from "@/lib/gl/history";

export const runtime = "nodejs";

// Where old free-text categories post (0.5.47, F4 slice 3). Reading is
// Admin-level, like the rest of the ledger; changing it re-posts rows, so
// it's the Super Admin's, like the chart (lib/gl/routeAccess.ts).
export async function GET() {
  const access = await glReader();
  if ("denied" in access) return access.denied;
  return NextResponse.json({ rows: await listCategoryMappings() });
}

export async function PUT(request: Request) {
  const access = await glWriter();
  if ("denied" in access) return access.denied;
  const body = await request.json().catch(() => null);
  try {
    const result = await saveCategoryMappings(body?.changes, { id: access.session.uid, username: access.session.username });
    return NextResponse.json({ ...result, rows: await listCategoryMappings() });
  } catch (err) {
    return glErrorResponse(err);
  }
}
