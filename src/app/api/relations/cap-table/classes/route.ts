import { NextRequest, NextResponse } from "next/server";
import { withSaveKey } from "@/lib/saveKeyServer";
import { createCapClass } from "@/lib/capTable";
import { parseCapClassInput } from "@/lib/capTableDisplay";
import { relationsAccess, relationsConflict } from "@/lib/relationsRoute";

export const runtime = "nodejs";

// A share class on the cap table (0.5.125): ordinary, or preferred with its
// liquidation preference.
export const POST = withSaveKey("cap_class", async (req: NextRequest) => {
  const access = await relationsAccess("edit");
  if (!access.ok) return access.response;
  const parsed = parseCapClassInput(await req.json().catch(() => null));
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    const id = await createCapClass(parsed.value, access.session.uid);
    return NextResponse.json({ id }, { status: 201 });
  } catch (err) {
    const conflict = relationsConflict(err);
    if (conflict) return conflict;
    throw err;
  }
});
