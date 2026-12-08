import { NextRequest, NextResponse } from "next/server";
import { withSaveKey } from "@/lib/saveKeyServer";
import { glErrorResponse, glWriter } from "@/lib/gl/routeAccess";
import { createEntryFromLine } from "@/lib/bankMatching";
import { getJournalEntry } from "@/lib/gl/journal";

export const runtime = "nodejs";

const positive = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v > 0 ? v : null);

// Posts the entry for a statement line with nothing in the books and
// matches the line to it: { lineId, accountId, description } (0.5.79, A5
// part 3). Super Admin only, like any manual journal entry, until the
// accountant role (F1); Admins match lines to what's already there.
export const POST = withSaveKey<{ params: { id: string } }>("bank-line-entry", async (req: NextRequest, { params }) => {
  const access = await glWriter();
  if ("denied" in access) return access.denied;
  const statementId = Number(params.id);
  const body = await req.json().catch(() => null);
  const lineId = positive(body?.lineId);
  const accountId = positive(body?.accountId);
  if (!Number.isInteger(statementId) || statementId <= 0 || !lineId) return NextResponse.json({ error: "Choose the statement line" }, { status: 400 });
  if (!accountId) return NextResponse.json({ error: "Choose the account for the other side" }, { status: 400 });
  const description = typeof body?.description === "string" ? body.description : "";
  try {
    const entryId = await createEntryFromLine(statementId, lineId, { accountId, description }, { id: access.session.uid, username: access.session.username });
    return NextResponse.json({ entry: await getJournalEntry(entryId) }, { status: 201 });
  } catch (err) {
    return glErrorResponse(err);
  }
});
