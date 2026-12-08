import { NextRequest, NextResponse } from "next/server";
import { withSaveKey } from "@/lib/saveKeyServer";
import { createRound, listRounds } from "@/lib/fundingRounds";
import { parseRoundInput } from "@/lib/relationsDisplay";
import { relationsAccess } from "@/lib/relationsRoute";

export const runtime = "nodejs";

// Funding rounds (0.5.102, Investor & Government Relations part 3).
export async function GET() {
  const access = await relationsAccess("view");
  if (!access.ok) return access.response;
  return NextResponse.json({ rounds: await listRounds() });
}

export const POST = withSaveKey("funding_round", async (req: NextRequest) => {
  const access = await relationsAccess("edit");
  if (!access.ok) return access.response;
  const parsed = parseRoundInput(await req.json().catch(() => null));
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const round = await createRound(parsed.value, access.session.uid);
  return NextResponse.json({ round }, { status: 201 });
});
