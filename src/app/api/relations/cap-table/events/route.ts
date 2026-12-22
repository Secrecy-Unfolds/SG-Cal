import { NextRequest, NextResponse } from "next/server";
import { withSaveKey } from "@/lib/saveKeyServer";
import { getCapBasis, recordCapEvent } from "@/lib/capTable";
import { parseCapEventInput } from "@/lib/capTableDisplay";
import { relationsAccess, relationsConflict } from "@/lib/relationsRoute";
import { todayMuscat } from "@/lib/time";

export const runtime = "nodejs";

// An entry on the cap table (0.5.125): the opening holdings, new shares, a
// transfer, the option pool, options granted / exercised / returned, or the
// switch to shares. A funding round's issue has its own route.
export const POST = withSaveKey("cap_event", async (req: NextRequest) => {
  const access = await relationsAccess("edit");
  if (!access.ok) return access.response;
  const basis = await getCapBasis();
  const body = await req.json().catch(() => null);
  // The form says which basis it showed; quantities are read in that one.
  if (body && typeof body === "object" && (body as { kind?: unknown }).kind !== "opening" && (body as { seenBasis?: unknown }).seenBasis !== basis) {
    return NextResponse.json({ error: "The cap table changed to shares since this was opened: reload the page and enter it again." }, { status: 409 });
  }
  const parsed = parseCapEventInput(body, basis, todayMuscat());
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    const id = await recordCapEvent(parsed.value, basis, access.session.uid);
    return NextResponse.json({ id }, { status: 201 });
  } catch (err) {
    const conflict = relationsConflict(err);
    if (conflict) return conflict;
    throw err;
  }
});
