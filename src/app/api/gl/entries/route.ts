import { NextRequest, NextResponse } from "next/server";
import { withSaveKey } from "@/lib/saveKeyServer";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { getJournalEntry, listJournalEntriesPage, postJournalEntry } from "@/lib/gl/journal";
import { glErrorResponse, glReader, glWriter } from "@/lib/gl/routeAccess";
import { validateEntryLines } from "@/lib/gl/glDisplay";
import { GlError } from "@/lib/gl/errors";

export const runtime = "nodejs";

// The journal, newest first (0.5.43). Admin-level.
export async function GET(req: NextRequest) {
  const access = await glReader();
  if ("denied" in access) return access.denied;
  const { searchParams } = new URL(req.url);
  const page = Number(searchParams.get("page")) || 1;
  const pageSize = Math.min(Number(searchParams.get("pageSize")) || DEFAULT_PAGE_SIZE, 100);
  const accountId = Number(searchParams.get("accountId")) || null;
  const { rows, total } = await listJournalEntriesPage(
    { from: searchParams.get("from"), to: searchParams.get("to"), accountId },
    page,
    pageSize
  );
  return NextResponse.json({ entries: rows, total });
}

// A manual journal entry. Super Admin only, until F1 (the user's choice,
// 2026-11-28). The lines are checked here and again by the database.
export const POST = withSaveKey("gl-entry", async (req: NextRequest) => {
  const access = await glWriter();
  if ("denied" in access) return access.denied;
  const body = await req.json().catch(() => null);
  const lines = Array.isArray(body?.lines)
    ? body.lines.map((l: Record<string, unknown>) => ({
        accountId: Number(l?.accountId),
        description: typeof l?.description === "string" ? l.description : "",
        debit: Number(l?.debit) || 0,
        credit: Number(l?.credit) || 0,
      }))
    : [];
  const currency = typeof body?.currency === "string" ? body.currency.trim().toUpperCase() : "";
  try {
    // Typed amounts may have only as many decimals as the currency is
    // written with (0.5.57: 3 for the rial, 2 for the dollar).
    // postJournalEntry itself allows up to 3, what a line holds, so an
    // automatic posting of an older figure is never refused.
    const decimalsError = currency ? validateEntryLines(lines, currency) : null;
    if (decimalsError) throw new GlError(decimalsError);
    const id = await postJournalEntry({
      date: body?.date,
      description: typeof body?.description === "string" ? body.description : "",
      currency,
      lines,
      actor: { id: access.session.uid, username: access.session.username },
    });
    return NextResponse.json({ entry: await getJournalEntry(id) }, { status: 201 });
  } catch (err) {
    return glErrorResponse(err);
  }
});
