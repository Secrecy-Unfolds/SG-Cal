import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { canSeePayslip, getPayslipLine, payslipReport } from "@/lib/payslips";
import { renderReportPdf } from "@/lib/pdf/reportPdf";
import { recordDataAccess } from "@/lib/dataAccessLog";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

// One payslip as a PDF (0.5.94, payroll part 3): the person themselves, HR,
// the accountant or the releaser. Anyone else gets "not found", like files.
// Each download is logged.
export async function GET(_req: NextRequest, { params }: { params: { lineId: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const lineId = Number(params.lineId);
  const line = Number.isInteger(lineId) && lineId > 0 ? await getPayslipLine(lineId) : null;
  // Missing and not allowed answer alike, so a payslip's existence isn't
  // given away (like /api/files).
  if (!line || !(await canSeePayslip(session, line))) return NextResponse.json({ error: goneMessage("payslip", "removed, or isn't yours to open") }, { status: 404 });
  const report = await payslipReport(line);
  // Stamped as from payroll, not from whoever downloaded it (it goes with
  // the employee).
  const pdf = await renderReportPdf(report, { by: "SeaGuard payroll", at: new Date() });
  const filename = `${report.filenameBase.replace(/[^A-Za-z0-9._-]/g, "-")}.pdf`;
  await recordDataAccess(session, { kind: "report", subject: "payslip", recordId: lineId, details: { format: "pdf", fileName: filename, person: line.username, month: line.run_month } });
  return new NextResponse(new Uint8Array(pdf), {
    status: 200,
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "no-store" },
  });
}
