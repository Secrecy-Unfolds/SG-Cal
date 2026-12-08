import { NextRequest, NextResponse } from "next/server";
import { withSaveKey } from "@/lib/saveKeyServer";
import { getJournalEntry, reverseJournalEntry } from "@/lib/gl/journal";
import { sourceRef } from "@/lib/gl/glDisplay";
import { glErrorResponse, glWriter } from "@/lib/gl/routeAccess";
import { reconciledStatementOfEntry } from "@/lib/bankReconciliation";

export const runtime = "nodejs";

// Reverse a posted entry (0.5.43): posts the mirror entry, dated `date`,
// with the reason. Super Admin only. Posted entries are never edited or
// deleted; this is how a mistake is undone.
// 0.5.47: manual entries only. An automatic entry follows its record: undone
// here, the next change to the record would post it again, counting it
// twice beside the correction.
export const POST = withSaveKey<{ params: { id: string } }>("gl-reverse", async (req: NextRequest, { params }) => {
  const access = await glWriter();
  if ("denied" in access) return access.denied;
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const body = await req.json().catch(() => null);
  const entry = await getJournalEntry(id);
  // 0.5.82: a year-end close is undone by reopening its year.
  if (entry && entry.source_type === "year_end") {
    return NextResponse.json(
      { error: `This is the year-end close of ${entry.source_id}. Reopen the year under General Ledger → Year-end close instead.` },
      { status: 409 }
    );
  }
  if (entry && entry.source_type !== "manual") {
    return NextResponse.json(
      {
        error: `This entry was posted automatically from ${sourceRef(entry.source_type, entry.source_id)}. Change or delete that record instead, and the journal follows it.`,
      },
      { status: 409 }
    );
  }
  // 0.5.80: an entry matched on a reconciled bank statement stays, or the
  // reconciled balance would change under it.
  const reconciled = entry ? await reconciledStatementOfEntry(id) : null;
  if (reconciled) {
    return NextResponse.json(
      {
        error: `This entry is matched on a reconciled bank statement (${reconciled.period_start} to ${reconciled.period_end}). Reopen that reconciliation under Accounting → Bank first.`,
      },
      { status: 409 }
    );
  }
  try {
    const reversalId = await reverseJournalEntry(id, {
      date: body?.date,
      reason: body?.reason,
      actor: { id: access.session.uid, username: access.session.username },
    });
    return NextResponse.json({ entry: await getJournalEntry(reversalId) }, { status: 201 });
  } catch (err) {
    return glErrorResponse(err);
  }
});
