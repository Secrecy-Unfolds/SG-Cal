import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { actOnBatch, getBatch, type BatchAction } from "@/lib/payrollBatches";
import { approverEmails } from "@/lib/approvals";
import { getEmailsByIds } from "@/lib/users";
import { sendMailInBackground } from "@/lib/mailer";
import { wrap, introText } from "@/lib/emailShell";
import { glActor, withGlPosting } from "@/lib/gl/postings";
import { payrollErrorResponse } from "../../_errors";

export const runtime = "nodejs";

// { action: "submit" | "verify" | "return" | "release" | "cancel", comment }.
// Release posts the month's salaries and their payment.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const body = await req.json().catch(() => null);
  const action = body?.action as BatchAction;
  if (!["submit", "verify", "return", "release", "cancel"].includes(action)) return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  const comment = typeof body?.comment === "string" ? body.comment : "";
  try {
    const out = await withGlPosting(glActor(session), () => actOnBatch(id, action, session, comment));
    const found = await getBatch(id);
    if (found && action !== "cancel") {
      const month = found.batch.run_month.slice(0, 7);
      // introText escapes the text itself.
      const who = session.username;
      const [title, text, to] =
        action === "submit"
          ? ["Payroll to verify", `${who} submitted the ${month} payroll (${found.batch.people} people) for you to verify (Approvals in the app).`, await approverEmails({ kind: "accountant", approverId: null })]
          : action === "verify"
            ? ["Payroll to release", `${who} verified the ${month} payroll (${found.batch.people} people); it waits for your release (Approvals in the app).`, await approverEmails({ kind: "executive", approverId: null })]
            : action === "return"
              ? ["Payroll returned", `${who} returned the ${month} payroll: ${comment}.`, out.preparedBy ? await getEmailsByIds([out.preparedBy]) : []]
              : ["Payroll released", `${who} released the ${month} payroll; it's posted. Upload the bank transfer list to the bank.`, out.preparedBy ? await getEmailsByIds([out.preparedBy]) : []];
      if (to.length) sendMailInBackground({ to, subject: `${title}: ${month}`, html: wrap(title, title, introText(text)) });
    }
    return NextResponse.json({ ok: true, status: out.status });
  } catch (err) {
    return payrollErrorResponse(err);
  }
}
