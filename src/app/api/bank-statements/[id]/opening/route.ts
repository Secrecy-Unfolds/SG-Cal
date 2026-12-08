import { NextRequest, NextResponse } from "next/server";
import { withSaveKey } from "@/lib/saveKeyServer";
import { glErrorResponse, glWriter } from "@/lib/gl/routeAccess";
import { postOpeningBalance } from "@/lib/bankMatching";
import { getJournalEntry } from "@/lib/gl/journal";

export const runtime = "nodejs";

const positive = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v > 0 ? v : null);

// Posts the bank account's opening balance from its first statement's
// reconciliation: { amount (signed), accountId, description } (0.5.98).
// Super Admin only, like any manual journal entry.
export const POST = withSaveKey<{ params: { id: string } }>("bank-opening-balance", async (req: NextRequest, { params }) => {
  const access = await glWriter();
  if ("denied" in access) return access.denied;
  const statementId = Number(params.id);
  const body = await req.json().catch(() => null);
  const accountId = positive(body?.accountId);
  const amount = typeof body?.amount === "number" && Number.isFinite(body.amount) ? body.amount : null;
  if (!Number.isInteger(statementId) || statementId <= 0) return NextResponse.json({ error: "Choose the statement" }, { status: 400 });
  if (amount === null || amount === 0) return NextResponse.json({ error: "Enter the opening amount (not zero)" }, { status: 400 });
  if (!accountId) return NextResponse.json({ error: "Choose the account for the other side" }, { status: 400 });
  const description = typeof body?.description === "string" ? body.description : "";
  try {
    const entryId = await postOpeningBalance(statementId, { amount, accountId, description }, { id: access.session.uid, username: access.session.username });
    return NextResponse.json({ entry: await getJournalEntry(entryId) }, { status: 201 });
  } catch (err) {
    return glErrorResponse(err);
  }
});
