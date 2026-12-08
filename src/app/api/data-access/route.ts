import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isDataAccessKind, listDataAccessPage } from "@/lib/dataAccessLog";
import { isValidIsoDate } from "@/lib/imports/cells";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";

export const runtime = "nodejs";

// GET /api/data-access?userId=&kind=file|report&from=&to=&refused=1&page=&pageSize=
// The Data access page's list (app/(app)/data-access, lib/dataAccessLog.ts):
// who opened a sensitive file or downloaded a report. Super Admin only.
// A filter value that isn't valid is ignored (that filter is left off), as
// the Audit Log's route does for an unknown entity type.
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (session.role !== "super_admin") {
    return NextResponse.json({ error: "Only the Super Admin can view this" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const userIdParam = Number(searchParams.get("userId"));
  const userId = Number.isInteger(userIdParam) && userIdParam > 0 ? userIdParam : undefined;
  const kindParam = searchParams.get("kind");
  const kind = isDataAccessKind(kindParam) ? kindParam : undefined;
  const fromParam = searchParams.get("from");
  const from = fromParam && isValidIsoDate(fromParam) ? fromParam : undefined;
  const toParam = searchParams.get("to");
  const to = toParam && isValidIsoDate(toParam) ? toParam : undefined;
  const refusedOnly = searchParams.get("refused") === "1";
  const page = Number(searchParams.get("page")) || 1;
  const pageSize = Number(searchParams.get("pageSize")) || DEFAULT_PAGE_SIZE;

  const { rows, total } = await listDataAccessPage({ userId, kind, from, to, refusedOnly }, page, pageSize);
  return NextResponse.json({ rows, total });
}
