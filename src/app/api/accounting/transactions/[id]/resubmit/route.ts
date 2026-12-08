import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { resubmitRejectedTransaction, transactionForBrowser } from "@/lib/accounting";
import { getSuperAdminRecipientEmails, sendMailInBackground } from "@/lib/mailer";
import { expenseApprovalNeededEmail } from "@/lib/accountingEmailTemplates";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

function parseId(idParam: string): number | null {
  const id = Number(idParam);
  return Number.isInteger(id) && id > 0 ? id : null;
}

const REFUSALS = {
  NOT_FOUND: { status: 404, error: goneMessage("expense") },
  NOT_REJECTED: { status: 409, error: "Only a rejected expense can be moved to the open period" },
  NOT_IN_CLOSED_PERIOD: { status: 409, error: "This expense isn't dated in a closed period, so there's nothing to move" },
  TODAY_CLOSED: {
    status: 409,
    error: "Today's date is inside a closed period too — reopen that period first, then move this expense",
  },
} as const;

// 0.4.54 — "Move to open period": a rejected expense dated in a closed
// period moves to today and goes back to pending, for a Super Admin to
// decide again (see resubmitRejectedTransaction in lib/accounting.ts).
// Admin-level, same as adding/deleting a transaction.
export async function POST(_req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role)) {
    return NextResponse.json({ error: "Only Admins and Super Admins can move an expense" }, { status: 403 });
  }

  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  const result = await resubmitRejectedTransaction(id, { id: session.uid, username: session.username });
  if (!result.ok) {
    const refusal = REFUSALS[result.reason];
    return NextResponse.json({ error: refusal.error }, { status: refusal.status });
  }

  // Pending again → the same "needs approval" email a new over-threshold
  // expense sends.
  const recipients = await getSuperAdminRecipientEmails("accounting");
  const { subject, html } = expenseApprovalNeededEmail(result.transaction, session.username);
  sendMailInBackground({ to: recipients, subject, html });

  // Receipt as the checked link, never the storage address (0.5.37).
  return NextResponse.json({ transaction: transactionForBrowser(result.transaction) });
}
