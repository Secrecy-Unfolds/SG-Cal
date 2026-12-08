import { NextRequest, NextResponse } from "next/server";
import { goneMessage } from "@/lib/notFound";
import { getJournalEntry } from "@/lib/gl/journal";
import { glReader } from "@/lib/gl/routeAccess";

export const runtime = "nodejs";

// One journal entry with its lines (0.5.43). Admin-level.
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const access = await glReader();
  if ("denied" in access) return access.denied;
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const entry = await getJournalEntry(id);
  if (!entry) return NextResponse.json({ error: goneMessage("journal entry") }, { status: 404 });
  return NextResponse.json({ entry });
}
