import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { getPlanById, getPlanDeleteSummary } from "@/lib/plans";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

// 0.5.112: what deleting this plan (process / strategy / idea / stage) takes
// with it, for the delete dialog's counts. Admin-level, like the delete.
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role)) {
    return NextResponse.json({ error: "Only Admins and Super Admins can delete plans" }, { status: 403 });
  }
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const plan = await getPlanById(id);
  if (!plan) return NextResponse.json({ error: goneMessage("plan") }, { status: 404 });
  return NextResponse.json({ summary: await getPlanDeleteSummary(id) });
}
