import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { canAccessModule } from "@/lib/orgModules";
import { procurementPeriodReport } from "@/lib/reports/periodReports";
import { ReportInputError, createReportContext } from "@/lib/reports/context";
import { renderReportPdf } from "@/lib/pdf/reportPdf";
import { pdfStamp } from "@/lib/pdf/stamp";
import { recordDataAccess } from "@/lib/dataAccessLog";

export const runtime = "nodejs";

// Procurement → Purchase orders → "Download volume/spend report (PDF)".
// Prints Reports → Procurement report (lib/reports/periodReports.ts) for the
// chosen period, so both downloads are the same report: totals, every PO and
// every vendor invoice in the period (0.5.29).
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role) && !(await canAccessModule(session, "procurement"))) {
    return NextResponse.json({ error: "Only Admins and Super Admins can view this" }, { status: 403 });
  }

  const periodStart = req.nextUrl.searchParams.get("periodStart");
  const periodEnd = req.nextUrl.searchParams.get("periodEnd");
  if (!periodStart || !periodEnd) {
    return NextResponse.json({ error: "periodStart and periodEnd are required" }, { status: 400 });
  }

  let result;
  try {
    result = await procurementPeriodReport.build({ from: periodStart, to: periodEnd }, createReportContext(session));
  } catch (err) {
    if (err instanceof ReportInputError) return NextResponse.json({ error: err.message }, { status: 400 });
    throw err;
  }
  const buffer = await renderReportPdf(result, await pdfStamp(session.uid, session.username));
  // Recorded like a Reports-page download (lib/dataAccessLog.ts, 0.5.36).
  await recordDataAccess(session, {
    kind: "report",
    subject: "procurement",
    details: { format: "pdf", filters: { from: periodStart, to: periodEnd }, rows: result.csv.rows.length, from: "Purchase orders page" },
  });

  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="procurement-report-${periodStart}-to-${periodEnd}.pdf"`,
    },
  });
}
