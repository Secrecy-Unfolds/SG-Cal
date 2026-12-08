import { NextRequest, NextResponse } from "next/server";
import { glErrorResponse, glReader } from "@/lib/gl/routeAccess";
import { GL_STATEMENT_REPORTS, isGlStatementName } from "@/lib/reports/glStatementReports";
import { ReportInputError, createReportContext, type ReportParams } from "@/lib/reports/context";
import { toCsv } from "@/lib/reports/csv";
import { renderReportPdf } from "@/lib/pdf/reportPdf";
import { pdfStamp } from "@/lib/pdf/stamp";
import { recordDataAccess } from "@/lib/dataAccessLog";

export const runtime = "nodejs";

const FORMATS = ["json", "pdf", "csv"] as const;
type Format = (typeof FORMATS)[number];

// GET /api/gl/statements/<profit-and-loss | balance-sheet | trial-balance |
// general-ledger>?format=json|pdf|csv&from=&to=&asOf=&accountId=&costCenter=
// (0.5.48). Accounting → Statements reads the JSON; the PDF and CSV are the
// same files the Reports page gives (lib/reports/glStatementReports.ts), and
// a download is logged like one. Admin-level only, like the whole ledger.
export async function GET(req: NextRequest, { params }: { params: { statement: string } }) {
  const access = await glReader();
  if ("denied" in access) return access.denied;
  if (!isGlStatementName(params.statement)) return NextResponse.json({ error: "No such statement" }, { status: 404 });
  const report = GL_STATEMENT_REPORTS[params.statement];

  const format = (req.nextUrl.searchParams.get("format") ?? "json") as Format;
  if (!FORMATS.includes(format)) return NextResponse.json({ error: "format must be json, pdf or csv" }, { status: 400 });
  const input: ReportParams = {};
  req.nextUrl.searchParams.forEach((value, key) => {
    if (key !== "format") input[key] = value;
  });

  try {
    if (format === "json") return NextResponse.json(await report.load(input));

    const { session } = access;
    const result = await report.build(input, createReportContext(session));
    const filename = `${result.filenameBase.replace(/[^A-Za-z0-9._-]/g, "-")}.${format}`;
    const headers = { "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "no-store" };
    const body =
      format === "csv" ? toCsv(result.csv) : new Uint8Array(await renderReportPdf(result, await pdfStamp(session.uid, session.username)));
    await recordDataAccess(session, {
      kind: "report",
      subject: report.catalog.key,
      details: { format, filters: input, rows: result.csv.rows.length, fileName: filename, from: "Accounting → Statements" },
    });
    return new NextResponse(body, {
      status: 200,
      headers: { ...headers, "Content-Type": format === "csv" ? "text/csv; charset=utf-8" : "application/pdf" },
    });
  } catch (err) {
    if (err instanceof ReportInputError) return NextResponse.json({ error: err.message }, { status: 400 });
    return glErrorResponse(err);
  }
}
