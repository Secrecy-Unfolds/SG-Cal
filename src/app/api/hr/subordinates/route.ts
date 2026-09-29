import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { listSubordinatesWithDetailsPage } from "@/lib/hr";

export const runtime = "nodejs";

// Backs MyTeamCard's paginated "My Team" list on the Profile page —
// `viewerId` always comes from the session, never a query param, since this
// is always "my" subordinates and never anyone else's. Any role may call
// it (matches /api/hr/leave-balance's "any role" pattern) — it's inherently
// scoped to the caller's own reporting chain, which is empty for most users.
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const page = Number(searchParams.get("page")) || 1;
  const pageSize = Number(searchParams.get("pageSize")) || undefined;
  const { rows, total } = await listSubordinatesWithDetailsPage(session.uid, page, pageSize);
  return NextResponse.json({ members: rows, total });
}
