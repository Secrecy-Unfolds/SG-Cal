import { NextRequest, NextResponse } from "next/server";
import { withSaveKey } from "@/lib/saveKeyServer";
import { createCapConvertible } from "@/lib/capTable";
import { parseCapConvertibleInput } from "@/lib/capTableDisplay";
import { relationsAccess, relationsConflict } from "@/lib/relationsRoute";
import { todayMuscat } from "@/lib/time";

export const runtime = "nodejs";

// A SAFE or convertible note on the cap table (0.5.125). It converts when a
// funding round's shares are issued with it picked.
export const POST = withSaveKey("cap_convertible", async (req: NextRequest) => {
  const access = await relationsAccess("edit");
  if (!access.ok) return access.response;
  const parsed = parseCapConvertibleInput(await req.json().catch(() => null), todayMuscat());
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    const convertible = await createCapConvertible(parsed.value, access.session.uid);
    return NextResponse.json({ convertible }, { status: 201 });
  } catch (err) {
    const conflict = relationsConflict(err);
    if (conflict) return conflict;
    throw err;
  }
});
