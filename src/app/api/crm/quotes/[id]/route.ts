import { NextRequest, NextResponse } from "next/server";
import { deleteCrmQuote, updateCrmQuote } from "@/lib/crmQuotes";
import { parseCrmQuoteInput } from "@/lib/crmDisplay";
import { crmAccess, crmConflict, parseCrmId } from "@/lib/crmRoute";
import { moneyDecimalsError } from "@/lib/moneyPrecision";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

// Edit a draft quotation (0.5.117).
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const access = await crmAccess("edit");
  if (!access.ok) return access.response;
  const id = parseCrmId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const parsed = parseCrmQuoteInput(await req.json().catch(() => null));
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const decimals = moneyDecimalsError(
    parsed.input.currency,
    Object.fromEntries(parsed.input.lines.map((l, i) => [`Line ${i + 1}'s unit price`, l.unitPrice]))
  );
  if (decimals) return NextResponse.json({ error: decimals }, { status: 400 });
  try {
    const quote = await updateCrmQuote(id, parsed.input);
    if (!quote) return NextResponse.json({ error: goneMessage("quotation") }, { status: 404 });
    return NextResponse.json({ quote });
  } catch (err) {
    const conflict = crmConflict(err);
    if (conflict) return conflict;
    throw err;
  }
}

// Only a draft.
export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const access = await crmAccess("edit");
  if (!access.ok) return access.response;
  const id = parseCrmId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  try {
    if (!(await deleteCrmQuote(id))) return NextResponse.json({ error: goneMessage("quotation") }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    const conflict = crmConflict(err);
    if (conflict) return conflict;
    throw err;
  }
}
