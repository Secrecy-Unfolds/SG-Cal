import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { listMyKpis } from "@/lib/kpi";

export const runtime = "nodejs";

// Phase 3's self-service view — always the caller's own KPIs, never a param,
// so there's no permission check to get wrong here beyond being logged in.
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json({ kpis: await listMyKpis(session.uid) });
}
