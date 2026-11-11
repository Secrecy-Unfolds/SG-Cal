import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getEmailsByIds, isAdminLevel } from "@/lib/users";
import { deleteLeaveRequest, decideLeaveRequest, getLeaveRequestById } from "@/lib/hr";
import { sendMailInBackground } from "@/lib/mailer";
import { leaveRequestDecidedEmail } from "@/lib/hrEmailTemplates";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

function parseId(idParam: string): number | null {
  const id = Number(idParam);
  return Number.isInteger(id) && id > 0 ? id : null;
}

// Admin-level only — approve or reject someone's leave request.
export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role)) {
    return NextResponse.json({ error: "Only Admins and Super Admins can decide this" }, { status: 403 });
  }

  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  const existing = await getLeaveRequestById(id);
  if (!existing) return NextResponse.json({ error: goneMessage("leave request", "canceled") }, { status: 404 });
  // Same rule as requisitions: a decision is final. 409 = stale page
  // (another admin decided it, or the employee canceled), which also makes
  // AppShell reload the list (lib/staleWrite.ts).
  if (existing.status !== "pending") {
    return NextResponse.json({ error: "Only a pending request can be decided" }, { status: 409 });
  }

  const body = await req.json().catch(() => null);
  const status = body?.status;
  if (status !== "approved" && status !== "rejected") {
    return NextResponse.json({ error: "status must be 'approved' or 'rejected'" }, { status: 400 });
  }

  const request = await decideLeaveRequest(id, { status, decidedBy: session.uid });
  // null: decided (or canceled) by someone else between the check above and
  // the update — the conditional UPDATE made sure only one decision landed.
  if (!request) return NextResponse.json({ error: "Only a pending request can be decided" }, { status: 409 });

  const recipients = await getEmailsByIds([request.user_id]);
  const { subject, html } = leaveRequestDecidedEmail(request, session.username);
  sendMailInBackground({ to: recipients, subject, html });

  return NextResponse.json({ request });
}

// The requester can withdraw their own request, only while it's still pending.
export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  const existing = await getLeaveRequestById(id);
  if (!existing) return NextResponse.json({ error: goneMessage("leave request", "canceled") }, { status: 404 });

  if (existing.user_id !== session.uid) {
    return NextResponse.json({ error: "You can only cancel your own request" }, { status: 403 });
  }
  if (existing.status !== "pending") {
    return NextResponse.json({ error: "Only a pending request can be canceled" }, { status: 409 });
  }

  // false: decided (or canceled in another tab) between the check above and
  // the delete — the conditional DELETE never removes a decided request.
  if (!(await deleteLeaveRequest(id))) {
    return NextResponse.json({ error: "Only a pending request can be canceled" }, { status: 409 });
  }
  return NextResponse.json({ ok: true });
}
