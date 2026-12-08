import { NextRequest, NextResponse } from "next/server";
import { glReader } from "@/lib/gl/routeAccess";
import { MATCH_MESSAGES, matchLine, unmatchLine } from "@/lib/bankMatching";

export const runtime = "nodejs";

const positive = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v > 0 ? v : null);

// Confirms a match: { lineId, journalLineId } (0.5.78, A5 part 2). The
// amounts must be equal, the entry must be on this bank account in the
// books, and the statement must still be open. Admin-level.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const access = await glReader();
  if ("denied" in access) return access.denied;
  const statementId = Number(params.id);
  const body = await req.json().catch(() => null);
  const lineId = positive(body?.lineId);
  const journalLineId = positive(body?.journalLineId);
  if (!Number.isInteger(statementId) || statementId <= 0 || !lineId || !journalLineId) {
    return NextResponse.json({ error: "Choose the statement line and the entry to match" }, { status: 400 });
  }
  const outcome = await matchLine(statementId, lineId, journalLineId, access.session.uid);
  if (outcome !== "OK") {
    const [status, error] = MATCH_MESSAGES[outcome];
    return NextResponse.json({ error }, { status });
  }
  return NextResponse.json({ ok: true });
}

// Undoes a match: { lineId }, while the statement is open.
export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const access = await glReader();
  if ("denied" in access) return access.denied;
  const statementId = Number(params.id);
  const body = await req.json().catch(() => null);
  const lineId = positive(body?.lineId);
  if (!Number.isInteger(statementId) || statementId <= 0 || !lineId) return NextResponse.json({ error: "Choose the statement line" }, { status: 400 });
  const outcome = await unmatchLine(statementId, lineId);
  if (outcome !== "OK") {
    const [status, error] = MATCH_MESSAGES[outcome];
    return NextResponse.json({ error }, { status });
  }
  return NextResponse.json({ ok: true });
}
