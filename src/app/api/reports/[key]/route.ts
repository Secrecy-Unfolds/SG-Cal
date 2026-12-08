import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { reportByKey } from "@/lib/reports/registry";
import { ReportInputError, createReportContext, type ReportParams } from "@/lib/reports/context";
import { toCsv } from "@/lib/reports/csv";
import { renderReportPdf } from "@/lib/pdf/reportPdf";
import { pdfStamp } from "@/lib/pdf/stamp";
import { recordDataAccess } from "@/lib/dataAccessLog";

export const runtime = "nodejs";

// GET /api/reports/<key>?format=pdf|csv&<the report's filters>
// One route for every report on the Reports page (lib/reports/registry.ts).
// Access is each report's own canRun: the same rule as the app page that
// holds that data (scoped 2026-11-17, "same as viewing").
export async function GET(req: NextRequest, { params }: { params: { key: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const report = reportByKey(params.key);
  if (!report) return NextResponse.json({ error: "No such report" }, { status: 404 });

  const format = req.nextUrl.searchParams.get("format");
  if (format !== "pdf" && format !== "csv") {
    return NextResponse.json({ error: "format must be pdf or csv" }, { status: 400 });
  }

  const ctx = createReportContext(session);
  if (!(await report.canRun(ctx))) {
    return NextResponse.json({ error: "You don't have access to this report" }, { status: 403 });
  }

  const input: ReportParams = {};
  req.nextUrl.searchParams.forEach((value, key) => {
    if (key !== "format") input[key] = value;
  });

  let result;
  try {
    result = await report.build(input, ctx);
  } catch (err) {
    if (err instanceof ReportInputError) return NextResponse.json({ error: err.message }, { status: 400 });
    throw err;
  }

  const filename = `${result.filenameBase.replace(/[^A-Za-z0-9._-]/g, "-")}.${format}`;
  const headers = {
    "Content-Disposition": `attachment; filename="${filename}"`,
    "Cache-Control": "no-store",
  };
  // Who downloaded which report, with what filters (lib/dataAccessLog.ts,
  // 0.5.36). Recorded once the file is ready, never blocking it.
  const logDownload = () =>
    recordDataAccess(session, {
      kind: "report",
      subject: params.key,
      details: { format, filters: input, rows: result.csv.rows.length, attachments: result.attachments?.length ?? 0, fileName: filename },
    });
  if (format === "csv") {
    const csv = toCsv(result.csv);
    await logDownload();
    return new NextResponse(csv, {
      status: 200,
      headers: { ...headers, "Content-Type": "text/csv; charset=utf-8" },
    });
  }
  const pdf = await renderReportPdf(result, await pdfStamp(session.uid, session.username));
  await logDownload();
  return new NextResponse(new Uint8Array(pdf), {
    status: 200,
    headers: { ...headers, "Content-Type": "application/pdf" },
  });
}
