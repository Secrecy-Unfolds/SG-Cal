import { todayMuscat } from "@/lib/time";
import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { canAccessModule } from "@/lib/orgModules";
import {
  createTransaction,
  isTransactionType,
  listTransactionsPage,
  redactPayrollTransactionsForViewer,
  transactionForBrowser,
  transactionsForBrowser,
} from "@/lib/accounting";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { getAdminLevelRecipientEmails, getSuperAdminRecipientEmails, sendMailInBackground } from "@/lib/mailer";
import { expenseApprovalNeededEmail, transactionCreatedEmail } from "@/lib/accountingEmailTemplates";
import { approverEmails, stepsFor } from "@/lib/approvals";
import { loadOrgSnapshot } from "@/lib/orgHierarchy";
import { getRecordScopeForUser, type RecordScope } from "@/lib/orgScope";
import { withSaveKey } from "@/lib/saveKeyServer";
import { isReceiptUpload } from "@/lib/blobRead";
import { checkPostingAccountChoice } from "@/lib/gl/accounts";
import { moneyDecimalsError } from "@/lib/moneyPrecision";
import { CLOSED_PERIOD_MESSAGE } from "@/lib/periodClosing";
import { canModule } from "@/lib/orgModules";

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
  // Receipts as the checked link, never the storage address (0.5.37).
  return NextResponse.json({ transactions: transactionsForBrowser(redactPayrollTransactionsForViewer(rows, isAdmin)), total });
}

// withSaveKey: a retry from the same form after a lost reply gets the first
// reply back instead of creating a second record (lib/saveKeyServer.ts).
export const POST = withSaveKey("transaction", async (req: NextRequest) => {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  // 0.5.89 (A2, phase c): staff with Edit on Accounting file expense claims;
  // they wait for approval (if over a threshold) and the accountant's check
  // before they count (lib/accounting.ts approvalStepsFor).
  const staff = !isAdminLevel(session.role);
  if (staff && !(await canModule(session, "accounting", "edit"))) {
    return NextResponse.json({ error: "You need Edit on Accounting to file an expense claim" }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const date = typeof body?.date === "string" && body.date ? body.date : todayMuscat();
  const description = typeof body?.description === "string" ? body.description.trim() : "";
  const amount = typeof body?.amount === "number" ? body.amount : NaN;
  const currency = typeof body?.currency === "string" && body.currency.trim() ? body.currency.trim() : "OMR";
  const type = isTransactionType(body?.type) ? body.type : null;
  const category = typeof body?.category === "string" ? body.category.trim() : "";
  const financialAccountId = typeof body?.financialAccountId === "number" ? body.financialAccountId : null;
  const attachmentUrl = typeof body?.attachmentUrl === "string" && body.attachmentUrl ? body.attachmentUrl : null;
  // Only a receipt uploaded through /api/accounting/upload (0.5.33): never
  // another address, and never another kind of stored file (e.g. an HR
  // scan), which the receipt link would otherwise open.
  if (attachmentUrl !== null && !isReceiptUpload(attachmentUrl)) {
    return NextResponse.json({ error: "Upload the attachment again, through the form" }, { status: 400 });
  }
  const taxable = typeof body?.taxable === "boolean" ? body.taxable : false;
  const vatRate = typeof body?.vatRate === "number" ? body.vatRate : null;
  const projectId = typeof body?.projectId === "number" ? body.projectId : null;
  const teamId = typeof body?.teamId === "number" ? body.teamId : null;
  const departmentId = typeof body?.departmentId === "number" ? body.departmentId : null;

  if (!type) {
    return NextResponse.json({ error: "type must be 'income' or 'expense'" }, { status: 400 });
  }
  if (staff && type !== "expense") {
    return NextResponse.json({ error: "Staff entries are expense claims; income is entered by Accounting" }, { status: 403 });
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    return NextResponse.json({ error: "A positive amount is required" }, { status: 400 });
  }
  const decimalsError = moneyDecimalsError(currency, { Amount: amount });
  if (decimalsError) return NextResponse.json({ error: decimalsError }, { status: 400 });
  // 0.5.45: the ledger account it posts to — an income account for income,
  // an expense account for an expense.
  const account = await checkPostingAccountChoice(body?.glAccountId, type);
  if (!account.ok) return NextResponse.json({ error: account.error }, { status: 400 });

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
      glAccountId: account.id,
    });
  } catch (err: any) {
    if (err?.message === "PERIOD_CLOSED") {
      return NextResponse.json({ error: CLOSED_PERIOD_MESSAGE }, { status: 400 });
    }
    throw err;
  }

  if (transaction.status === "pending") {
    // 0.5.88 (F6): whoever the first approval step waits for (the manager,
    // or the CEO and the Super Admins); a pending row without steps (not
    // expected) still goes to the Super Admins.
    const [first] = await stepsFor("expense", [transaction.id]);
    const recipients = first
      ? await approverEmails({ kind: first.kind, approverId: first.approver_id })
      : await getSuperAdminRecipientEmails("accounting");
    const { subject, html } = expenseApprovalNeededEmail(transaction, session.username);
    sendMailInBackground({ to: recipients, subject, html });
  } else {
    const recipients = await getAdminLevelRecipientEmails("accounting");
    const { subject, html } = transactionCreatedEmail(transaction, session.username);
    sendMailInBackground({ to: recipients, subject, html });
  }

  // The emails above use the real row (they never show the receipt); the
  // reply carries only the checked link (0.5.37).
  return NextResponse.json({ transaction: transactionForBrowser(transaction) }, { status: 201 });
});
