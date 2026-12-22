import { NextRequest, NextResponse } from "next/server";
import { withSaveKey } from "@/lib/saveKeyServer";
import { createCapHolder } from "@/lib/capTable";
import { parseCapHolderInput } from "@/lib/capTableDisplay";
import { relationsAccess, relationsConflict } from "@/lib/relationsRoute";

export const runtime = "nodejs";

// A holder on the cap table (0.5.125).
export const POST = withSaveKey("cap_holder", async (req: NextRequest) => {
  const access = await relationsAccess("edit");
  if (!access.ok) return access.response;
  const parsed = parseCapHolderInput(await req.json().catch(() => null));
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    const holder = await createCapHolder(parsed.value, access.session.uid);
    return NextResponse.json({ holder }, { status: 201 });
  } catch (err) {
    const conflict = relationsConflict(err);
    if (conflict) return conflict;
    throw err;
  }
});
