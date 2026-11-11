import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isErrorReportStatus, updateErrorReportStatus } from "@/lib/errorReports";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

// Resolving/ignoring a report is Super-Admin-only — same audience this
// whole feature reports to.
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (session.role !== "super_admin") {
    return NextResponse.json({ error: "Only a Super Admin can update an issue report" }, { status: 403 });
  }

  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  const body = (await req.json().catch(() => null)) as { status?: unknown } | null;
  const status = body?.status;
  if (!isErrorReportStatus(status)) {
    return NextResponse.json({ error: 'status must be "open", "resolved", or "ignored"' }, { status: 400 });
  }

  const report = await updateErrorReportStatus(id, status, session.uid, session.username);
  if (!report) return NextResponse.json({ error: goneMessage("issue report") }, { status: 404 });

  return NextResponse.json({ ok: true });
}
