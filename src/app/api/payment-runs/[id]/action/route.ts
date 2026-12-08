import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { changePaymentRun, getPaymentRun } from "@/lib/paymentRuns";
import { approverEmails } from "@/lib/approvals";
import { getEmailsByIds } from "@/lib/users";
import { sendMailInBackground } from "@/lib/mailer";
import { paymentRunEmail } from "@/lib/accountingEmailTemplates";
import { glActor, withGlPosting } from "@/lib/gl/postings";
import { paymentRunErrorResponse } from "../../_errors";

export const runtime = "nodejs";

// { action: "submit" | "return" | "cancel" | "release", comment }. Submit:
// the accountant; return and release: the CEO or the Super Admin (release
// records the payments and posts them); cancel: either.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const body = await req.json().catch(() => null);
  const action = body?.action;
  if (!["submit", "return", "cancel", "release"].includes(action)) return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  const comment = typeof body?.comment === "string" ? body.comment : "";
  try {
    const out = await withGlPosting(glActor(session), () => changePaymentRun(id, action, session, comment));
    const found = await getPaymentRun(id);
    if (found && action !== "cancel") {
      const email = paymentRunEmail(action === "submit" ? "submitted" : action === "return" ? "returned" : "released", found.run, session.username, comment);
      const to = action === "submit" ? await approverEmails({ kind: "executive", approverId: null }) : out.createdBy ? await getEmailsByIds([out.createdBy]) : [];
      if (to.length) sendMailInBackground({ to, subject: email.subject, html: email.html });
    }
    return NextResponse.json({ ok: true, released: out.released });
  } catch (err) {
    return paymentRunErrorResponse(err);
  }
}
