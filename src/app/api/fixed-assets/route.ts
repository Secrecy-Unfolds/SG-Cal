import { NextResponse } from "next/server";
import { glReader } from "@/lib/gl/routeAccess";
import { fixedAssetsView } from "@/lib/fixedAssets";

export const runtime = "nodejs";

// The depreciating assets and what the books hold for each (0.5.85, A7
// part 2). Admin-level, like the rest of the ledger.
export async function GET() {
  const access = await glReader();
  if ("denied" in access) return access.denied;
  return NextResponse.json(await fixedAssetsView());
}
