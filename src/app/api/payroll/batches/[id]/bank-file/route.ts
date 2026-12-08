import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { payrollRoles } from "@/lib/payroll";
import { bankFileTable } from "@/lib/payslips";
import { toCsv } from "@/lib/reports/csv";
import { recordDataAccess } from "@/lib/dataAccessLog";

export const runtime = "nodejs";

// The bank transfer list for a released payroll (0.5.94, part 3): each
// person's bank, IBAN and net pay, as CSV to upload to the bank. HR, the
// accountant or the releaser; each download is logged (it holds IBANs).
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const roles = await payrollRoles(session);
  if (!roles.isHr && !roles.isAccountant && !roles.isReleaser) return NextResponse.json({ error: "Only HR, the accountant or the releaser downloads it" }, { status: 403 });
  const id = Number(params.id);
  const table = Number.isInteger(id) && id > 0 ? await bankFileTable(id) : null;
  if (!table) return NextResponse.json({ error: "Only a released payroll has a bank transfer list" }, { status: 404 });
  const filename = `salary-transfers-${id}.csv`;
  await recordDataAccess(session, { kind: "report", subject: "payroll-bank-file", recordId: id, details: { format: "csv", rows: table.rows.length, fileName: filename } });
  return new NextResponse(toCsv(table), {
    status: 200,
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "no-store" },
  });
}
