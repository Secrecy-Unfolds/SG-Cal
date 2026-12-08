import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getEmailsByIds, isAdminLevel } from "@/lib/users";
import { decideTransaction, deleteTransaction, getTransactionById, transactionForBrowser } from "@/lib/accounting";
import { getAdminLevelRecipientEmails, sendMailInBackground } from "@/lib/mailer";
import { expenseDecidedEmail, transactionDeletedEmail } from "@/lib/accountingEmailTemplates";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

function parseId(idParam: string): number | null {
  const id = Number(idParam);
  return Number.isInteger(id) && id > 0 ? id : null;
}

// 0.4.54: approving would change a closed month's totals; rejecting
// doesn't, and a rejected one can then be moved to the open period
// (POST …/[id]/resubmit).
const CLOSED_PERIOD_APPROVE_ERROR =
  "This expense is dated in a closed period, so it can't be approved. Reject it, then use \"Move to open period\" to decide it again.";

// Super-Admin-only — approve or reject a pending expense.
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (session.role !== "super_admin") {
    return NextResponse.json({ error: "Only a Super Admin can decide this" }, { status: 403 });
  }

  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  const existing = await getTransactionById(id);
  if (!existing) return NextResponse.json({ error: goneMessage("transaction") }, { status: 404 });
  if (existing.status !== "pending") {
    return NextResponse.json({ error: "Only a pending expense can be decided" }, { status: 409 });
  }

  const body = await req.json().catch(() => null);
  const status = body?.status;
  if (status !== "approved" && status !== "rejected") {
    return NextResponse.json({ error: "status must be 'approved' or 'rejected'" }, { status: 400 });
  }
  if (status === "approved" && existing.in_closed_period) {
    return NextResponse.json({ error: CLOSED_PERIOD_APPROVE_ERROR }, { status: 409 });
  }

  const transaction = await decideTransaction(id, { status, decidedBy: session.uid, decidedByUsername: session.username });
  // null: decided or deleted by someone else between the check above and
  // the update (the conditional UPDATE made sure only one decision landed),
  // or — approving only — its period was closed in that same moment.
  if (!transaction) {
    const now = await getTransactionById(id);
    if (!now) return NextResponse.json({ error: goneMessage("transaction") }, { status: 404 });
    if (now.status !== "pending") {
      return NextResponse.json({ error: "Only a pending expense can be decided" }, { status: 409 });
    }
    return NextResponse.json({ error: CLOSED_PERIOD_APPROVE_ERROR }, { status: 409 });
  }

  if (transaction.created_by) {
    const recipients = await getEmailsByIds([transaction.created_by]);
    const { subject, html } = expenseDecidedEmail(transaction, session.username);
    sendMailInBackground({ to: recipients, subject, html });
  }

  // Receipt as the checked link, never the storage address (0.5.37).
  return NextResponse.json({ transaction: transactionForBrowser(transaction) });
}

// Admin-level can delete any transaction, including auto-posted ones from a
// received Purchase Order or a payroll run — same trust model as the rest
// of the app (Admin-level can already do everything in Procurement).
export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role)) {
    return NextResponse.json({ error: "Only Admins and Super Admins can delete transactions" }, { status: 403 });
  }

  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  const existing = await getTransactionById(id);
  if (!existing) return NextResponse.json({ error: goneMessage("transaction") }, { status: 404 });

  try {
    await deleteTransaction(id, { id: session.uid, username: session.username });
  } catch (err: any) {
    if (err?.message === "PERIOD_CLOSED") {
      return NextResponse.json({ error: "This transaction is in a closed accounting period" }, { status: 400 });
    }
    throw err;
  }

  const recipients = await getAdminLevelRecipientEmails("accounting");
  const { subject, html } = transactionDeletedEmail(existing, session.username);
  sendMailInBackground({ to: recipients, subject, html });

  return NextResponse.json({ ok: true });
}
