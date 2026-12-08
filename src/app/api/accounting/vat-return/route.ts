import { NextRequest, NextResponse } from "next/server";
import { glReader } from "@/lib/gl/routeAccess";
import { loadVatReturn } from "@/lib/vatReturn";
import { parseQuarterKey, quarterOf } from "@/lib/vatReturnDisplay";
import { toMuscatDateInput } from "@/lib/time";

export const runtime = "nodejs";

// The VAT return for a quarter (0.5.76, A6 part 5): ?quarter=2026-Q4, the
// current quarter when left out. Admin-level, like the General Ledger.
export async function GET(req: NextRequest) {
  const access = await glReader();
  if ("denied" in access) return access.denied;
  const raw = req.nextUrl.searchParams.get("quarter");
  const quarter = raw ? parseQuarterKey(raw) : quarterOf(toMuscatDateInput(new Date()));
  if (!quarter) return NextResponse.json({ error: "quarter must look like 2026-Q4" }, { status: 400 });
  return NextResponse.json(await loadVatReturn(quarter), { headers: { "Cache-Control": "no-store" } });
}
