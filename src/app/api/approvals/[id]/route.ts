import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { approverEmails, decideStep } from "@/lib/approvals";
import { decideTransaction, getTransactionById } from "@/lib/accounting";
import { getEmailsByIds } from "@/lib/users";
import { sendMailInBackground } from "@/lib/mailer";
import { expenseApprovalNeededEmail, expenseDecidedEmail } from "@/lib/accountingEmailTemplates";

export const runtime = "nodejs";

// Decides one approval step (0.5.88, F6 phase b): { decision: "approve" |
// "reject", comment }. Its decider is checked inside (lib/approvals.ts).
// Rejecting rejects the expense; approving the last step approves it
// (decideTransaction, which posts it); otherwise the next approver is told.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const body = await req.json().catch(() => null);
  const decision = body?.decision;
  if (decision !== "approve" && decision !== "reject") return NextResponse.json({ error: "Approve or reject" }, { status: 400 });
  const comment = typeof body?.comment === "string" ? body.comment.trim() : "";
  if (decision === "reject" && !comment) return NextResponse.json({ error: "Say why it's rejected" }, { status: 400 });

  const outcome = await decideStep(id, decision, comment, session);
  if (!outcome.ok) return NextResponse.json({ error: outcome.error }, { status: outcome.status });

  if (outcome.final) {
    const decided = await decideTransaction(outcome.documentId, { status: outcome.final, decidedBy: session.uid, decidedByUsername: session.username });
    if (decided?.created_by) {
      const { subject, html } = expenseDecidedEmail(decided, session.username);
      sendMailInBackground({ to: await getEmailsByIds([decided.created_by]), subject, html });
    }
    return NextResponse.json({ ok: true, final: outcome.final });
  }
  if (outcome.next) {
    const t = await getTransactionById(outcome.documentId);
    if (t) {
      const { subject, html } = expenseApprovalNeededEmail(t, t.created_by_username ?? "Someone");
      sendMailInBackground({ to: await approverEmails(outcome.next), subject, html });
    }
  }
  return NextResponse.json({ ok: true, final: null });
}
