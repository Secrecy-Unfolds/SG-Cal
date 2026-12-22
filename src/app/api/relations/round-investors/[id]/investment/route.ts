import { NextRequest, NextResponse } from "next/server";
import { linkInvestment, listLinkableInvestments, unlinkInvestment } from "@/lib/fundingRounds";
import { parseId, relationsAccess, relationsConflict } from "@/lib/relationsRoute";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

const GONE = goneMessage("round entry");

// The investments Accounting recorded for this investor that it can link
// (0.5.102): the money itself is the accountant's to record.
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const access = await relationsAccess("edit");
  if (!access.ok) return access.response;
  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const investments = await listLinkableInvestments(id);
  if (!investments) return NextResponse.json({ error: GONE }, { status: 404 });
  return NextResponse.json({ investments });
}

// Links one: the investor becomes Invested.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const access = await relationsAccess("edit");
  if (!access.ok) return access.response;
  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const body = await req.json().catch(() => null);
  const investmentId = parseId(String(body?.investmentId ?? ""));
  if (!investmentId) return NextResponse.json({ error: "Pick the investment" }, { status: 400 });
  try {
    const entry = await linkInvestment(id, investmentId, access.session.uid);
    if (!entry) return NextResponse.json({ error: GONE }, { status: 404 });
    return NextResponse.json({ entry });
  } catch (err) {
    const conflict = relationsConflict(err);
    if (conflict) return conflict;
    throw err;
  }
}

// Unlinks it: back to Committed (the investment stays in Accounting).
export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const access = await relationsAccess("edit");
  if (!access.ok) return access.response;
  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  try {
    const entry = await unlinkInvestment(id, access.session.uid);
    if (!entry) return NextResponse.json({ error: GONE }, { status: 404 });
    return NextResponse.json({ entry });
  } catch (err) {
    // 0.5.125: refused while its shares are on the cap table
    const conflict = relationsConflict(err);
    if (conflict) return conflict;
    throw err;
  }
}
