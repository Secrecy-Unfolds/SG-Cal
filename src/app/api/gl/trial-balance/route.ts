import { NextRequest, NextResponse } from "next/server";
import { toMuscatDateInput } from "@/lib/time";
import { trialBalance } from "@/lib/gl/journal";
import { glErrorResponse, glReader } from "@/lib/gl/routeAccess";

export const runtime = "nodejs";

// The trial balance at the end of `asOf` (default: today, Muscat). Admin-level.
export async function GET(req: NextRequest) {
  const access = await glReader();
  if ("denied" in access) return access.denied;
  const asOf = new URL(req.url).searchParams.get("asOf") || toMuscatDateInput(new Date());
  try {
    return NextResponse.json(await trialBalance(asOf));
  } catch (err) {
    return glErrorResponse(err);
  }
}
