import { NextResponse } from "next/server";
import { glReader } from "@/lib/gl/routeAccess";
import { loadAgeing } from "@/lib/ageing";

export const runtime = "nodejs";

// What customers owe us and what we owe vendors, by age (0.5.70, A4 part 2).
// Admin-level, like the General Ledger and Accounting's Statements tab.
export async function GET() {
  const access = await glReader();
  if ("denied" in access) return access.denied;
  return NextResponse.json(await loadAgeing(), { headers: { "Cache-Control": "no-store" } });
}
