import { NextRequest, NextResponse } from "next/server";
import { glErrorResponse, glReader } from "@/lib/gl/routeAccess";
import { deleteStatement } from "@/lib/bankStatements";
import { statementView } from "@/lib/bankMatching";
import { reconciliationView, setStatementBalances } from "@/lib/bankReconciliation";
import { parseStatementAmount } from "@/lib/bankStatementDisplay";

export const runtime = "nodejs";

const parseId = (raw: string) => {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
};

// One imported statement with its lines (0.5.77, A5 part 1), each with its
// match, or a suggestion and other candidates (0.5.78, part 2). Admin-level.
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const access = await glReader();
  if ("denied" in access) return access.denied;
  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const found = await statementView(id);
  if (!found) return NextResponse.json({ error: "That statement no longer exists" }, { status: 404 });
  // 0.5.80 (part 4): the reconciliation alongside.
  return NextResponse.json({ ...found, reconciliation: await reconciliationView(id) });
}

// The opening and closing balances of an open statement (0.5.80, part 4):
// { openingBalance?, closingBalance? }, each a number, text as banks write
// it, or null to clear. Admin-level.
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const access = await glReader();
  if ("denied" in access) return access.denied;
  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const body = await req.json().catch(() => null);
  const read = (key: "openingBalance" | "closingBalance"): number | null | undefined | "bad" => {
    if (!body || !(key in body)) return undefined;
    const v = body[key];
    if (v === null || v === "") return null;
    if (typeof v === "number") return Number.isFinite(v) ? Math.round(v * 1000) / 1000 : "bad";
    if (typeof v === "string") return parseStatementAmount(v) ?? "bad";
    return "bad";
  };
  const openingBalance = read("openingBalance");
  const closingBalance = read("closingBalance");
  if (openingBalance === "bad" || closingBalance === "bad") return NextResponse.json({ error: "Enter the balance as a number" }, { status: 400 });
  try {
    await setStatementBalances(id, { openingBalance, closingBalance }, { id: access.session.uid, username: access.session.username });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return glErrorResponse(err);
  }
}

// Removes an open statement (to import it again); a reconciled one stays.
export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const access = await glReader();
  if ("denied" in access) return access.denied;
  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const outcome = await deleteStatement(id);
  if (outcome === "GONE") return NextResponse.json({ error: "That statement no longer exists" }, { status: 404 });
  if (outcome === "RECONCILED") return NextResponse.json({ error: "A reconciled statement can't be deleted" }, { status: 409 });
  return NextResponse.json({ ok: true });
}
