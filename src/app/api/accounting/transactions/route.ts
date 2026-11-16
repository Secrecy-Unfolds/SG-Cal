import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { canAccessModule } from "@/lib/orgModules";
import {
  createTransaction,
  isTransactionType,
  listTransactionsPage,
  redactPayrollTransactionsForViewer,
} from "@/lib/accounting";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { getAdminLevelRecipientEmails, getSuperAdminRecipientEmails, sendMailInBackground } from "@/lib/mailer";
import { expenseApprovalNeededEmail, transactionCreatedEmail } from "@/lib/accountingEmailTemplates";
import { loadOrgSnapshot } from "@/lib/orgHierarchy";
import { getRecordScopeForUser, type RecordScope } from "@/lib/orgScope";
import { withSaveKey } from "@/lib/saveKeyServer";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const isAdmin = isAdminLevel(session.role);
  if (!isAdmin && !(await canAccessModule(session, "accounting"))) {
    return NextResponse.json({ error: "Only Admins and Super Admins can view this" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const page = Number(searchParams.get("page")) || 1;
  const pageSize = Number(searchParams.get("pageSize")) || DEFAULT_PAGE_SIZE;
  // v4 per-record narrowing (lib/orgScope.ts) — Admin-level sees everything;
  // a plain viewer's scope depends on their Team/Project role.
  const scope: RecordScope = isAdmin ? { kind: "all" } : getRecordScopeForUser(await loadOrgSnapshot(), session.uid);
  const { rows, total } = await listTransactionsPage(scope, page, pageSize);
  return NextResponse.json({ transactions: redactPayrollTransactionsForViewer(rows, isAdmin), total });
}

// withSaveKey: a retry from the same form after a lost reply gets the first
// reply back instead of creating a second record (lib/saveKeyServer.ts).
export const POST = withSaveKey("transaction", async (req: NextRequest) => {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role)) {
    return NextResponse.json({ error: "Only Admins and Super Admins can add transactions" }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const date = typeof body?.date === "string" && body.date ? body.date : new Date().toISOString().slice(0, 10);
  const description = typeof body?.description === "string" ? body.description.trim() : "";
  const amount = typeof body?.amount === "number" ? body.amount : NaN;
  const currency = typeof body?.currency === "string" && body.currency.trim() ? body.currency.trim() : "OMR";
  const type = isTransactionType(body?.type) ? body.type : null;
  const category = typeof body?.category === "string" ? body.category.trim() : "";
  const financialAccountId = typeof body?.financialAccountId === "number" ? body.financialAccountId : null;
  const attachmentUrl = typeof body?.attachmentUrl === "string" && body.attachmentUrl ? body.attachmentUrl : null;
  const taxable = typeof body?.taxable === "boolean" ? body.taxable : false;
  const vatRate = typeof body?.vatRate === "number" ? body.vatRate : null;
  const projectId = typeof body?.projectId === "number" ? body.projectId : null;
  const teamId = typeof body?.teamId === "number" ? body.teamId : null;
  const departmentId = typeof body?.departmentId === "number" ? body.departmentId : null;

  if (!type) {
    return NextResponse.json({ error: "type must be 'income' or 'expense'" }, { status: 400 });
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    return NextResponse.json({ error: "A positive amount is required" }, { status: 400 });
  }

  let transaction;
  try {
    transaction = await createTransaction({
      date,
      description,
      amount,
      currency,
      type,
      category,
      createdBy: session.uid,
      createdByUsername: session.username,
      actorRole: session.role,
      financialAccountId,
      attachmentUrl,
      taxable,
      vatRate,
      projectId,
      teamId,
      departmentId,
    });
  } catch (err: any) {
    if (err?.message === "PERIOD_CLOSED") {
      return NextResponse.json({ error: "This date falls inside a closed accounting period" }, { status: 400 });
    }
    throw err;
  }

  if (transaction.status === "pending") {
    const recipients = await getSuperAdminRecipientEmails("accounting");
    const { subject, html } = expenseApprovalNeededEmail(transaction, session.username);
    sendMailInBackground({ to: recipients, subject, html });
  } else {
    const recipients = await getAdminLevelRecipientEmails("accounting");
    const { subject, html } = transactionCreatedEmail(transaction, session.username);
    sendMailInBackground({ to: recipients, subject, html });
  }

  return NextResponse.json({ transaction }, { status: 201 });
});
