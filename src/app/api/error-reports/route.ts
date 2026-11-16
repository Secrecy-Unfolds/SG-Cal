import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getSuperAdminEmails, insertErrorReport } from "@/lib/errorReports";
import { errorReportEmail } from "@/lib/errorReportEmailTemplates";
import { sendMailInBackground } from "@/lib/mailer";
import { withSaveKey } from "@/lib/saveKeyServer";

export const runtime = "nodejs";

// Any logged-in user can report an issue — this isn't module-gated like
// most writes in this app, since the error boundary that offers the
// button can be hit from literally any page.
// withSaveKey (0.4.83): a retry from the same form after a lost reply gets the
// first reply back instead of creating a second record (lib/saveKeyServer.ts).
export const POST = withSaveKey("error-report", async (req: NextRequest) => {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const errorMessage =
    typeof body.errorMessage === "string" && body.errorMessage.trim() ? body.errorMessage.trim().slice(0, 2000) : "Unknown error";
  const errorDigest = typeof body.errorDigest === "string" ? body.errorDigest.slice(0, 200) : null;
  const path = typeof body.path === "string" ? body.path.slice(0, 500) : null;
  const userAgent = typeof body.userAgent === "string" ? body.userAgent.slice(0, 500) : null;
  const userMessage =
    typeof body.userMessage === "string" && body.userMessage.trim() ? body.userMessage.trim().slice(0, 2000) : null;

  const report = await insertErrorReport({
    errorMessage,
    errorDigest,
    path,
    userAgent,
    userMessage,
    reportedBy: session.uid,
    reportedByUsername: session.username,
  });

  const emails = await getSuperAdminEmails();
  const { subject, html } = errorReportEmail(report);
  sendMailInBackground({ to: emails, subject, html });

  return NextResponse.json({ ok: true });
});
