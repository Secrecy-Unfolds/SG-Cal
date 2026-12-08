import { NextRequest, NextResponse } from "next/server";
import { glReader } from "@/lib/gl/routeAccess";
import { importStatement, listStatements } from "@/lib/bankStatements";
import { parseStatementAmount } from "@/lib/bankStatementDisplay";
import { previewOf, readStatementForm } from "./_read";

export const runtime = "nodejs";

// A bank or cash account's imported statements (0.5.77, A5 part 1).
// Admin-level, like the General Ledger, until the accountant role (F1).
export async function GET(req: NextRequest) {
  const access = await glReader();
  if ("denied" in access) return access.denied;
  const accountId = Number(req.nextUrl.searchParams.get("financialAccountId"));
  if (!Number.isInteger(accountId) || accountId <= 0) return NextResponse.json({ error: "Choose the bank or cash account" }, { status: 400 });
  return NextResponse.json({ statements: await listStatements(accountId) });
}

// Imports a statement: the file read with the form's mapping (saved for the
// account), its new lines stored, ones already imported left out. Rows it
// can't read stop the import unless the form says to skip them.
export async function POST(req: NextRequest) {
  const access = await glReader();
  if ("denied" in access) return access.denied;
  const form = await req.formData().catch(() => null);
  const read = await readStatementForm(form);
  if ("error" in read) return NextResponse.json({ error: read.error }, { status: read.status });
  if (read.mappingSource !== "form") return NextResponse.json({ error: "Confirm the column mapping first" }, { status: 400 });
  const { mapped, summary } = await previewOf(read);
  if (mapped.problems.length > 0 && form?.get("skipProblems") !== "1") {
    return NextResponse.json({ error: `${mapped.problems.length} row(s) couldn't be read`, problems: mapped.problems.slice(0, 30) }, { status: 400 });
  }
  if (mapped.lines.length === 0) return NextResponse.json({ error: "No transactions were found in the file" }, { status: 400 });
  // Balances: the file's (a balance column), else what the form typed.
  const typed = (key: string) => {
    const v = form?.get(key);
    if (typeof v !== "string" || v.trim() === "") return null;
    return parseStatementAmount(v);
  };
  const openingBalance = summary.openingBalance ?? typed("openingBalance");
  const closingBalance = summary.closingBalance ?? typed("closingBalance");
  const result = await importStatement({
    financialAccountId: read.accountId,
    fileName: read.fileName,
    mapping: read.mapping,
    lines: mapped.lines,
    openingBalance,
    closingBalance,
    actor: { id: access.session.uid, username: access.session.username },
  });
  if (result.statementId === null) {
    return NextResponse.json({ error: `Every line in this file was already imported (${result.duplicates})`, duplicates: result.duplicates }, { status: 409 });
  }
  return NextResponse.json(result, { status: 201 });
}
