import { NextRequest, NextResponse } from "next/server";
import { glErrorResponse, glReader } from "@/lib/gl/routeAccess";
import { reconcileStatement, reopenStatement } from "@/lib/bankReconciliation";

export const runtime = "nodejs";

const parseId = (raw: string) => {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
};

// Marks a statement reconciled, which locks its matches (0.5.80, A5 part
// 4): every line matched, nothing unexplained, earlier statements done.
// Admin-level.
export async function POST(_req: NextRequest, { params }: { params: { id: string } }) {
  const access = await glReader();
  if ("denied" in access) return access.denied;
  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  try {
    await reconcileStatement(id, { id: access.session.uid, username: access.session.username });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return glErrorResponse(err);
  }
}

// Reopens it (the latest reconciled statement of its account), to correct it.
export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const access = await glReader();
  if ("denied" in access) return access.denied;
  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  try {
    await reopenStatement(id, { id: access.session.uid, username: access.session.username });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return glErrorResponse(err);
  }
}
