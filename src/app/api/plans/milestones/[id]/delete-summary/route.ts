import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { getMilestoneDeleteSummary } from "@/lib/plans";
import { getMilestoneById } from "@/lib/planMilestones";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

// 0.5.112: what deleting this milestone takes with it (its stages, their
// steps and files), for the delete dialog's counts. Admin-level.
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role)) {
    return NextResponse.json({ error: "Only Admins and Super Admins can delete a milestone" }, { status: 403 });
  }
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const milestone = await getMilestoneById(id);
  if (!milestone) return NextResponse.json({ error: goneMessage("milestone") }, { status: 404 });
  return NextResponse.json({ summary: await getMilestoneDeleteSummary(id) });
}
